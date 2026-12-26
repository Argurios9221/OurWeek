import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { rateLimit } from 'express-rate-limit';
import { importRecipeFromUrl } from './recipe-import.js';
import { RESERVE_USD, saveRecipes, suggestRecipes } from './ai-recipes.js';
import { saveProducts, savedOffers } from './products.js';
import { registerWeeks } from './weeks.js';

const required = ['MONGODB_URI', 'WEB_ORIGIN', 'APP_USERS_JSON', 'JWT_SECRET'];
for (const name of required) {
  if (!process.env[name]) throw new Error(`Missing required environment variable: ${name}`);
}
if (process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters.');

const categories = ['breakfast', 'lunch', 'dinner', 'side'];
const tags = ['vegetarian', 'chicken', 'pork', 'beef', 'sweet', 'salad', 'soup', 'grill', 'fish', 'legumes', 'pasta', 'snack', 'light', 'other'];
const categoryLabels = { breakfast: 'Закуска', lunch: 'Обяд', dinner: 'Вечеря', side: 'Салата' };
const tagLabels = { vegetarian: 'Вегетарианско', chicken: 'Пилешко', pork: 'Свинско', beef: 'Телешко', sweet: 'Сладко', salad: 'Салати', soup: 'Супи', grill: 'Скара', fish: 'Риба', legumes: 'Бобови', pasta: 'Паста', snack: 'Закуски', light: 'Леко', other: 'Друго' };
let users;
try {
  users = JSON.parse(process.env.APP_USERS_JSON);
} catch {
  throw new Error('APP_USERS_JSON must be valid JSON. Use an array of household usernames and bcrypt password hashes.');
}
if (!Array.isArray(users) || users.length < 1 || users.some(user => !(user.username || user.email) || !user.passwordHash)) {
  throw new Error('APP_USERS_JSON must be a JSON array with username (or email) and bcrypt passwordHash for each household member.');
}
const app = express();
app.disable('x-powered-by');
// Render puts a proxy in front of the API; without this every visitor shares one login limit.
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: process.env.WEB_ORIGIN.split(',').map(value => value.trim()), methods: ['GET', 'POST', 'PUT', 'DELETE'], allowedHeaders: ['Content-Type', 'Authorization'] }));
app.use(express.json({ limit: '100kb' }));

const ingredientSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  quantity: { type: String, trim: true, default: '', maxlength: 60 }
}, { _id: false });

const recipeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
  category: { type: String, required: true, enum: categories },
  tags: { type: [{ type: String, enum: tags }], default: [] },
  ingredients: { type: [ingredientSchema], default: [] },
  instructions: { type: [{ type: String, trim: true, maxlength: 1000 }], default: [] },
  servings: { type: Number, default: 2, min: 1, max: 30 },
  source: { type: String, trim: true, default: '', maxlength: 300 },
  // Added for trying; the menu offers one such recipe a week until it has been cooked.
  trial: { type: Boolean }
}, { timestamps: true, versionKey: false });
recipeSchema.index({ name: 1 }, { unique: true });
recipeSchema.index({ category: 1, tags: 1, name: 1 });
const Recipe = mongoose.model('Recipe', recipeSchema);

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false });
app.post('/api/auth/login', limiter, async (req, res) => {
  const username = String(req.body?.username || req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const user = users.find(candidate => String(candidate.username || candidate.email).trim().toLowerCase() === username);
  const validPassword = await bcrypt.compare(password, user?.passwordHash || users[0].passwordHash);
  if (!user || !validPassword) return res.status(401).json({ error: 'Грешно потребителско име или парола.' });
  const token = jwt.sign({ sub: username }, process.env.JWT_SECRET, { expiresIn: '60d', issuer: 'ourweek-api', audience: 'ourweek-app' });
  res.json({ token, expiresIn: 60 * 24 * 3600 });
});

function requireLogin(req, res, next) {
  const token = req.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'Влезте, за да продължите.' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'ourweek-api', audience: 'ourweek-app' });
    next();
  } catch {
    res.status(401).json({ error: 'Сесията е изтекла. Влезте отново.' });
  }
}

const offerCategories = {
  produce: 'Плодове и зеленчуци', meat: 'Месо и риба', dairy: 'Млечни и яйца',
  bakery: 'Хляб и печива', pantry: 'Основни храни и замразени', drinks: 'Напитки',
  household: 'За дома и лична грижа', other: 'Други оферти'
};
let offerCache;
let offerCacheAt = 0;

// The catalogue's own category is more reliable than words in the product name.
const sourceCategories = [
  [/^(?:месо|риба)/, 'meat'], [/^млечни/, 'dairy'], [/^плодове/, 'produce'], [/^хляб/, 'bakery'],
  [/^(?:основни|готови|замразени|сладки)/, 'pantry'], [/напитки/, 'drinks'],
  [/^(?:почистване|дом |дом$|козметика|бебешки|мебели|градина|електроинструменти|техника|дрехи|играчки|спорт|стоки)/, 'household']
];

function classifyOffer(name, topic = '') {
  const source = sourceCategories.find(([pattern]) => pattern.test(topic.toLocaleLowerCase('bg')))?.[1];
  if (source) return source;
  const text = `${topic} ${name}`.toLocaleLowerCase('bg');
  if (/(?<!\p{L})мес(?:о|н)|пилеш|свинск|телешк|говежд|кайма|надениц|колбас|шунк|бекон|риба|филе елена|луканк/u.test(text)) return 'meat';
  if (/фъстъчено масло|слънчогледово|кокосов|зехтин|смес за/.test(text)) return 'pantry';
  if (/(?<!\p{L})чай(?!\p{L})|(?<!\p{L})сок(?!\p{L})/u.test(text)) return 'drinks';
  if (/мляко|сирене|кашкавал|масло|сметана|кисело|йогурт|яйц|извара|пудинг/.test(text)) return 'dairy';
  if (/хляб|печив|банич|кроасан|козунак|торта|пекарн|питк|багет/.test(text)) return 'bakery';
  if (/плод|зеленч|домати|краставиц|картоф|морков|чушк|банани|ябълк|мандарин|портокал|авокадо|салат|тиквич|лук|чесън|гъб|зеле|спанак/.test(text)) return 'produce';
  if (/напит|(?<!\p{L})вода|(?<!\p{L})кола(?!\p{L})|бира|пиво|вино|кафе|енергий/u.test(text)) return 'drinks';
  if (/препарат|почист|пране|перил|тоалет|шампоан|козмет|паста за зъби|домаш|парксайд|parkside|дрех|пуловер|пантал|обув|играчк|градин|инструмент|кухненск/.test(text)) return 'household';
  if (/ориз|боб|леща|паста|макарон|брашно|олио|захар|подправ|замраз|сладк|шоколад|бисквит|чипс|ядки|мед|консерва|сос|фурми/.test(text)) return 'pantry';
  return 'other';
}

function formatOfferPrice(value) {
  return Number(value) > 0 ? `${new Intl.NumberFormat('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value))} €` : '';
}

let offerRequest;
// Two phones opening the app together share one download.
function getCurrentOffers(forceRefresh = false) {
  if (!forceRefresh && offerCache && Date.now() - offerCacheAt < 30 * 60 * 1000) return Promise.resolve(offerCache);
  offerRequest ||= downloadOffers().finally(() => { offerRequest = undefined; });
  return offerRequest;
}

async function downloadOffers() {
  const todayText = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [year, month, day] = todayText.split('-').map(Number);
  const today = new Date(Date.UTC(year, month - 1, day));
  const weekday = today.getUTCDay();
  const offset = weekday === 0 ? 0 : (6 - weekday + 7) % 7;
  const saturday = weekday === 0 ? today : new Date(today.getTime() + offset * 86400000);
  const sunday = weekday === 0 ? today : new Date(saturday.getTime() + 86400000);
  const weekendStart = saturday.toISOString().slice(0, 10);
  const weekendEnd = sunday.toISOString().slice(0, 10);
  const headers = { 'User-Agent': 'OurWeek household shopping list (https://argurios9221.github.io/OurWeek/)' };
  const offers = [];
  let totalCatalog = 0;
  let totalPages = 1;

  const finish = (list, extra = {}) => {
    offerCache = { source: 'ePromocii', checkedAt: new Date().toISOString(), weekend: { from: weekendStart, to: weekendEnd }, totalCatalog, weekendFiltered: true, offers: list, ...extra };
    offerCacheAt = Date.now();
    return offerCache;
  };
  const loadPage = async page => {
    const url = new URL('https://epromocii.bg/wp-json/ebroshuri/v1/products');
    url.search = new URLSearchParams({ store: 'lidl', current: '0', page: String(page), per_page: '60' }).toString();
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Lidl offer service is unavailable.');
    const data = await response.json();
    totalCatalog = Number(data.total || totalCatalog);
    totalPages = Number(data.total_pages || totalPages);
    return Array.isArray(data.items) ? data.items : [];
  };
  const pages = [];
  try {
    pages.push(await loadPage(1));
    // Newest offers come first; stop at the first page where everything has expired.
    const expired = items => items.length > 0 && items.every(item => item.valid_to && item.valid_to < weekendStart);
    while (pages.length < Math.min(totalPages, 20) && !pages.some(expired)) {
      const next = Array.from({ length: Math.min(4, Math.min(totalPages, 20) - pages.length) }, (_, index) => pages.length + 1 + index);
      pages.push(...await Promise.all(next.map(loadPage)));
    }
  } catch (error) {
    // The source is down: use our own copy of the products.
    const saved = await savedOffers(weekendStart, weekendEnd);
    if (!saved.length) throw error;
    console.error('Lidl offers come from our copy:', error.message);
    return finish(saved, { fromCopy: true });
  }

  const seen = new Set();
  for (const items of pages) {
    const normalized = items.map(item => {
      const name = String(item.title || '').replace(/\s+-\s+Лидл$/i, '').trim();
      const image = String(item.image_url || '');
      const productUrl = String(item.url || '');
      const imageHost = (() => { try { return new URL(image).hostname; } catch { return ''; } })();
      const productHost = (() => { try { return new URL(productUrl).hostname; } catch { return ''; } })();
      if (!name || imageHost !== 'epromocii.bg' || productHost !== 'epromocii.bg') return null;
      const validFrom = String(item.valid_from || '');
      const validTo = String(item.valid_to || '');
      const category = classifyOffer(name, item.category_name || item.topic_name || '');
      return {
        name, category, image, url: productUrl, unitPrice: Number(item.unit_price_eur) || null, unit: String(item.unit_price_unit || ''),
        discount: Number(item.old_price_eur) > Number(item.price_eur) ? Math.round((1 - item.price_eur / item.old_price_eur) * 100) : 0,
        topic: String(item.category_name || item.topic_name || ''),
        measure: String(item.measure || ''), price: formatOfferPrice(item.price_eur), priceValue: Number(item.price_eur) || null, oldPriceValue: Number(item.old_price_eur) || null,
        previousPrice: formatOfferPrice(item.old_price_eur), validFrom, validTo,
        validity: validFrom && validTo ? `Важи ${validFrom.split('-').reverse().join('.')} – ${validTo.split('-').reverse().join('.')}` : 'Провери периода в Lidl',
        brochureUrl: String(item.brochure_page_url || item.brochure_url || '')
      };
    }).filter(Boolean);
    for (const offer of normalized) {
      if ((!offer.validFrom || offer.validFrom <= weekendEnd) && (!offer.validTo || offer.validTo >= weekendStart) && !seen.has(offer.url)) { seen.add(offer.url); offers.push(offer); }
    }
  }

  saveProducts(offers).catch(error => console.error('Unable to copy the products:', error.message));
  return finish(offers);
}

app.get('/api/health', (_req, res) => res.json({ ok: mongoose.connection.readyState === 1 }));
app.get('/api/meta', (_req, res) => res.json({ categories: Object.entries(categoryLabels).map(([id, label]) => ({ id, label })), tags: Object.entries(tagLabels).map(([id, label]) => ({ id, label })) }));
app.get('/api/offers', requireLogin, async (req, res) => {
  try { res.json(await getCurrentOffers(req.query.refresh === '1')); }
  catch (error) {
    console.error('Unable to refresh Lidl offers:', error.message);
    res.status(502).json({ error: 'Не успяхме да заредим актуалната брошура. Отвори официалната брошура на Lidl.' });
  }
});
const recipeImportLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: 'draft-8', legacyHeaders: false });
app.post('/api/recipes/import', requireLogin, recipeImportLimiter, async (req, res, next) => {
  const category = String(req.body?.category || '');
  if (!categories.includes(category)) return res.status(400).json({ error: 'Избери категория: закуска, обяд, вечеря или салата.' });
  try {
    const data = await importRecipeFromUrl(req.body?.url, category);
    // The menu puts light dishes at dinner, so an explicit choice of dinner is kept as a tag.
    if (category === 'dinner') data.tags = [...new Set([...data.tags, 'light'])];
    const recipe = await Recipe.create(data);
    res.status(201).json(recipe);
  } catch (error) {
    if (error.statusCode) return res.status(error.statusCode).json({ error: error.message });
    if (error?.code === 11000) return res.status(409).json({ error: 'Вече има рецепта с това име. Можеш да я намериш в колекцията.' });
    next(error);
  }
});
registerWeeks(app, requireLogin);
app.use('/api/recipes', requireLogin);
app.get('/api/recipes', async (req, res, next) => {
  try {
    const filter = {};
    if (categories.includes(req.query.category)) filter.category = req.query.category;
    if (tags.includes(req.query.tag)) filter.tags = req.query.tag;
    if (req.query.q) {
      const safe = String(req.query.q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = { $regex: safe, $options: 'i' };
    }
    const recipes = await Recipe.find(filter).sort({ category: 1, name: 1 }).limit(1000).lean();
    res.json(recipes);
  } catch (error) { next(error); }
});

app.post('/api/recipes', async (req, res, next) => {
  try {
    const recipe = await Recipe.create(req.body);
    res.status(201).json(recipe);
  } catch (error) { next(error); }
});

app.put('/api/recipes/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Невалиден идентификатор.' });
    const recipe = await Recipe.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true, strict: 'throw' });
    if (!recipe) return res.sendStatus(404);
    res.json(recipe);
  } catch (error) { next(error); }
});

app.delete('/api/recipes/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Невалиден идентификатор.' });
    const result = await Recipe.findByIdAndDelete(req.params.id);
    res.sendStatus(result ? 204 : 404);
  } catch (error) { next(error); }
});

/* AI recipe search. It runs in the background because it can take minutes. */
// The API bills in dollars; the household budget is in euro. ECB rate of 18 December 2026.
const USD_PER_EUR = 1.07;
const AI_BUDGET_EUR = Number(process.env.AI_BUDGET_EUR || 20);
const AI_BUDGET_USD = AI_BUDGET_EUR * USD_PER_EUR;
const AiUsage = mongoose.model('AiUsage', new mongoose.Schema({ _id: String, spentUsd: { type: Number, default: 0 } }, { versionKey: false }));
let aiJob = { status: 'idle' };

async function runAiSearch(focus) {
  let cost = 0;
  try {
    const [{ offers }, saved] = await Promise.all([getCurrentOffers(), Recipe.find({}, 'name').lean()]);
    const food = offers.filter(offer => ['meat', 'dairy', 'produce', 'pantry'].includes(offer.category));
    const found = await suggestRecipes({ focus, offers: food, existing: saved.map(recipe => recipe.name), onCost: amount => { cost += amount; } });
    const recipes = await saveRecipes(found, recipe => Recipe.create(recipe));
    if (found.length && !recipes.length) throw new Error('none of the found recipes could be saved');
    aiJob = { status: 'done', recipes };
  } catch (error) {
    console.error('AI recipe search failed:', error.message);
    aiJob = { status: 'error', error: 'Търсенето с AI не успя. Опитай отново по-късно.' };
    // The cost of an interrupted request is unknown, so keep the whole reserve.
    cost = Math.max(cost, error.name === 'APIConnectionTimeoutError' ? RESERVE_USD : cost);
  }
  await AiUsage.updateOne({ _id: 'total' }, { $inc: { spentUsd: cost - RESERVE_USD } }).catch(error => console.error('Unable to record AI cost:', error.message));
}

app.get('/api/ai', requireLogin, async (_req, res, next) => {
  try {
    const usage = await AiUsage.findById('total').lean();
    res.json({ ...aiJob, enabled: Boolean(process.env.ANTHROPIC_API_KEY), spentEur: Math.round((usage?.spentUsd || 0) / USD_PER_EUR * 100) / 100, budgetEur: AI_BUDGET_EUR });
  } catch (error) { next(error); }
});
app.post('/api/ai', requireLogin, async (req, res, next) => {
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'Търсенето с AI още не е включено.' });
  if (aiJob.status === 'running') return res.status(202).json(aiJob);
  const previous = aiJob;
  aiJob = { status: 'running' };
  try {
    await AiUsage.updateOne({ _id: 'total' }, { $setOnInsert: { spentUsd: 0 } }, { upsert: true });
    const reserved = await AiUsage.updateOne({ _id: 'total', spentUsd: { $lte: AI_BUDGET_USD - RESERVE_USD } }, { $inc: { spentUsd: RESERVE_USD } });
    if (!reserved.modifiedCount) { aiJob = previous; return res.status(402).json({ error: 'Бюджетът за AI е изчерпан.' }); }
    runAiSearch(Array.isArray(req.body?.focus) ? req.body.focus.map(value => String(value).slice(0, 60)).slice(0, 12) : []);
    res.status(202).json(aiJob);
  } catch (error) { aiJob = previous; next(error); }
});

app.use((error, _req, res, _next) => {
  if (error?.code === 11000) return res.status(409).json({ error: 'Вече има рецепта с това име.' });
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) return res.status(400).json({ error: error.message });
  console.error(error);
  res.status(500).json({ error: 'Възникна вътрешна грешка.' });
});

await mongoose.connect(process.env.MONGODB_URI);
const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`OurWeek API listening on port ${port}`));
