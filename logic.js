// Menu planning and shopping quantities. No DOM access, so it can be tested with Node.
(() => {
  const PEOPLE = 2;
  const DAYS = ['Понеделник', 'Вторник', 'Сряда', 'Четвъртък', 'Петък', 'Събота', 'Неделя'];
  const CATEGORIES = [
    { id: 'produce', label: 'Плодове и зеленчуци' }, { id: 'meat', label: 'Месо и риба' },
    { id: 'dairy', label: 'Млечни и яйца' }, { id: 'bakery', label: 'Хляб и тестени' },
    { id: 'pantry', label: 'Основни храни' }, { id: 'other', label: 'Други' },
    { id: 'spices', label: 'Подправки' }
  ];
  const lower = value => String(value ?? '').trim().toLocaleLowerCase('bg');
  // JavaScript's \b ignores Cyrillic, so word starts and ends are spelled out.
  const word = source => new RegExp(`(?<!\\p{L})(?:${source})`, 'u');

  /* ---------- Shopping categories ---------- */
  const RULES = [
    ['pantry', word('фъстъчено масло|кокосов|peanut butter|coconut|доматено пюре|доматен сос|домати от консерва|консерв|солети')],
    ['produce', word('кисело зеле|кисели краставич|eggplant|bell pepper|sweet potato|зелена салата')],
    ['meat', word('пиле|пилеш|свин|телеш|говеж|агнеш|пуеш|кайм|месо|надени|колбас|салам|шунк|бекон|слайс|риба|сьомг|скумри|скарид|кюфте|кебапче|ребра|chicken|pork|beef|lamb|sausage|bacon|ham(?!\\p{L})|fish|salmon|tuna|shrimp|turkey')],
    ['spices', word('сол(?!\\p{L})|(?:черен|червен|бял|лют) пипер|пипер(?!\\p{L})|риган|босилек|мащерк|кимион|къри|куркум|канела|индийско орехче|бахар|дафинов|подправ|чесън на прах|лук на прах|чубриц|джоджен|розмарин|ванилия|сода бикарбонат|бакпулвер|salt|black pepper|paprika|coriander|rosemary|sage(?!\\p{L})|chil+i|vanilla|seasoning|oregano|basil|thyme|cumin|curry|turmeric|cinnamon|nutmeg|allspice|bay lea|spice|garlic powder|onion powder|baking')],
    ['dairy', word('мляко|прясно мляко|кисело мляко|сирене|бяло|крема сирене|крем сирене|кашкавал|масло|сметан|готварска сметана|яйц|яйч|жълтъ|извара|моцарел|пармезан|milk|cheese|butter|cream|yogurt|eggs?(?!\\p{L})|mozzarella|parmesan')],
    ['bakery', word('хляб|земел|питк|тортил|кори|ньоки|козунак|bread|tortilla|gnocchi')],
    ['produce', word('домат|крастав|картоф|морков|чушк|банан|ябъл|мандарин|портокал|авокадо|салат|готова салата|тиквич|патладжан|лук(?!\\p{L})|чесън|гъб|зеле|брюкселск|броколи|карфиол|спанак|плод|зеленчу|магданоз|копър|лимон|ягод|грозде|круш|прасков|tomato|cucumber|potato|carrot|pepper|banana|apple|orange|avocado|lettuce|zucchini|onion|garlic|mushroom|cabbage|spinach|lemon|\\p{L}*berr|parsley|dill')],
    ['pantry', word('ориз|боб|леща|нахут|паста|макарон|спагети|фиде|брашно|нишесте|олио|зехтин|захар|мед(?!\\p{L})|овес|галета|бисквит|царевица|горчица|оцет|вино|ядки|орех|шоколад|rice|beans?(?!\\p{L})|lentil|chickpea|pasta|noodle|flour|starch|oil|sugar|honey|oat|vinegar|wine|mustard')]
  ];
  function classify(name) {
    const text = lower(name);
    return RULES.find(([, pattern]) => pattern.test(text))?.[0] || 'other';
  }

  /* ---------- Ingredient names: singular/plural and variants become one product ---------- */
  const ALIASES = [
    [/^домати? (?:от )?консерва$/, 'Домати от консерва'], [/^(?:червени? )?домати?$/, 'Домати'],
    [/^моркови?$/, 'Моркови'], [/^картофи?$/, 'Картофи'], [/^банани?$/, 'Банани'], [/^ябълк[аи]$/, 'Ябълки'],
    [/^лимони?$/, 'Лимони'], [/^краставиц[аи]$/, 'Краставици'], [/^тиквичк[аи]$/, 'Тиквички'],
    [/^(?:червен[аи] |зелен[аи] )?чушк[аи]$/, 'Чушки'], [/^(?:голям |едри глави |глав[аи] )?лук$/, 'Лук'],
    [/^(?:яйца|яйце|жълтъ(?:к|ци)|яйчни жълтъци)$/, 'Яйца'], [/^(?:смесена )?кайма$/, 'Кайма'],
    [/^(?:бяло |бяло саламурено )?сирене$/, 'Бяло сирене'], [/^(?:прясно )?зеле$/, 'Зеле'],
    [/^слайс(?:ове)? за сандвичи$/, 'Слайс за сандвичи'], [/^хляб(?: със семена)?$/, 'Хляб'],
    [/^(?:кафява |зелена |червена )?леща$/, 'Леща'], [/^(?:зрял |бял )?боб$/, 'Боб'],
    [/^пилешко(?: месо)?$/, 'Пилешко месо'], [/^свинско(?: месо| за готвене)?$/, 'Свинско месо']
  ];
  function canonicalName(name) {
    const text = lower(name).replace(/\s+/g, ' ');
    const alias = ALIASES.find(([pattern]) => pattern.test(text));
    if (alias) return alias[1];
    return text.charAt(0).toLocaleUpperCase('bg') + text.slice(1);
  }
  // "Сол, черен пипер и магданоз" is three products, not one.
  function splitNames(name) {
    const parts = String(name).split(/\s*,\s*|\s+и\s+/).filter(Boolean);
    return parts.length > 1 && classify(parts[0]) && parts.every(part => classify(part) === 'spices' || /^магданоз$/i.test(part)) ? parts : [name];
  }

  /* ---------- Quantities ---------- */
  // Average weights used when a recipe counts pieces instead of grams.
  const PIECES = {
    'Картофи': [180, 'бр.'], 'Моркови': [100, 'бр.'], 'Лук': [120, 'бр.'], 'Домати': [150, 'бр.'], 'Чушки': [130, 'бр.'],
    'Тиквички': [300, 'бр.'], 'Банани': [150, 'бр.'], 'Ябълки': [180, 'бр.'], 'Лимони': [120, 'бр.'],
    'Краставици': [250, 'бр.'], 'Чесън': [5, 'скилидки'], 'Магданоз': [50, 'връзки'], 'Копър': [50, 'връзки']
  };
  const SPOON = { 'Брашно': 10, 'Захар': 13, 'Мед': 21, 'Доматено пюре': 16, 'Доматен сос': 16, 'Галета': 8, 'Царевица': 15, 'Кисело мляко': 18, 'Горчица': 15, 'Магданоз': 4, 'Копър': 4, 'Сода бикарбонат': 14, 'Масло': 14 };
  const LIQUID = word('олио|зехтин|вода|прясно мляко|вино|червено вино|бяло вино|оцет|соев|сметана|готварска сметана|oil|water|milk|wine|vinegar|soy sauce');
  const NUMBER = '\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:[.,]\\d+)?';
  const AMOUNT = new RegExp(`(${NUMBER})(?:\\s*[–—-]\\s*(${NUMBER}))?`);
  const UNITS = [
    ['kg', /^(?:кг|kg)(?!\p{L})/u], ['g', /^(?:г|гр|грам[а]?|g|gr|grams?)(?!\p{L})/u], ['ml', /^(?:мл|ml)(?!\p{L})/u], ['l', /^(?:л|литър|литра|l)(?!\p{L})/u],
    ['oz', /^(?:oz|ounces?)(?!\p{L})/u], ['lb', /^(?:lbs?|pounds?)(?!\p{L})/u],
    ['tbsp', /^(?:с\.?\s?л\.?|супен\p{L}* лъжиц\p{L}*|tbsp|tablespoons?)(?!\p{L})/u], ['tsp', /^(?:ч\.?\s?л\.?|чаен\p{L}* лъжич\p{L}*|tsp|teaspoons?)(?!\p{L})/u],
    ['cup', /^(?:ч\.?\s?ч\.?|чаш[аи]|cups?)(?!\p{L})/u], ['clove', /^(?:скилидк|cloves?)/u], ['slice', /^(?:фили|slices?)/u], ['bunch', /^връзк/u],
    ['pack', /^(?:пакет|опаковк|пак(?!\p{L})|pack)/u], ['jar', /^(?:буркан|кофичк|консерв|кути)/u], ['head', /^(?:средна |малка |голяма )?глав/u]
  ];
  const toNumber = text => text.replace(',', '.').trim().split(/\s+/).reduce((sum, part) => {
    const [top, bottom] = part.split('/');
    return sum + (bottom ? Number(top) / Number(bottom) : Number(top));
  }, 0);
  const plainFractions = text => String(text ?? '').replace(/(\d)?\s*([½¼¾⅓⅔])/g, (_m, digit, sign) => `${digit ? `${digit} ` : ''}${{ '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3' }[sign]}`);

  function readAmount(text) {
    const match = text.match(AMOUNT);
    if (!match) return null;
    const rest = text.slice(match.index + match[0].length).trim();
    // For a range buy the larger amount.
    return { value: toNumber(match[2] || match[1]), unit: UNITS.find(([, pattern]) => pattern.test(rest))?.[0] || 'piece', rest };
  }
  function parseQuantity(quantity) {
    const text = lower(plainFractions(quantity));
    const inside = text.match(/\(([^)]*)\)/)?.[1];
    const weighed = inside && readAmount(inside);
    if (weighed && ['g', 'kg', 'ml', 'l'].includes(weighed.unit)) return weighed;
    return readAmount(text);
  }

  // Returns { unit, value, approx }, with everything possible turned into g or ml.
  function measure(rawName, quantity) {
    const amount = parseQuantity(quantity);
    if (!amount || !(amount.value > 0)) return null;
    const name = canonicalName(rawName);
    const { value, unit, rest } = amount;
    const grams = (each, approx = true) => ({ unit: 'g', value: value * each, approx });
    const liquid = LIQUID.test(lower(name));
    if (unit === 'g') return grams(1, false);
    if (unit === 'kg') return grams(1000, false);
    if (unit === 'ml') return { unit: 'ml', value, approx: false };
    if (unit === 'l') return { unit: 'ml', value: value * 1000, approx: false };
    if (unit === 'oz') return grams(28.35);
    if (unit === 'lb') return grams(453.6);
    if (unit === 'tbsp' || unit === 'tsp') {
      const share = unit === 'tbsp' ? 1 : 1 / 3;
      return liquid ? { unit: 'ml', value: value * 15 * share, approx: true } : grams((SPOON[name] || 8) * share);
    }
    if (unit === 'cup') return liquid ? { unit: 'ml', value: value * 240, approx: true } : { unit: 'cup', value, approx: false };
    if (unit === 'slice') return name === 'Хляб' ? grams(40) : { unit: 'slice', value, approx: false };
    if (unit === 'head' && name === 'Зеле') return grams(1000);
    if (['piece', 'clove', 'bunch', 'head'].includes(unit) && PIECES[name]) {
      const big = /голям|едр/.test(`${lower(rawName)} ${rest}`);
      return grams(PIECES[name][0] * (big ? 1.5 : 1));
    }
    return { unit: unit === 'head' ? 'piece' : unit, value, approx: false };
  }

  const LABELS = { piece: ['бр.', 'бр.'], cup: ['чаша', 'чаши'], slice: ['филия', 'филии'], clove: ['скилидка', 'скилидки'], bunch: ['връзка', 'връзки'], pack: ['опаковка', 'опаковки'], jar: ['буркан/кутия', 'буркана/кутии'] };
  const decimal = value => new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 2 }).format(value);
  function formatMetric(value, unit, approx) {
    const step = value >= 1000 ? 50 : approx && value >= 50 ? 10 : value >= 20 ? 5 : 1;
    const rounded = Math.ceil(value / step - 1e-6) * step;
    const text = rounded >= 1000 ? `${decimal(rounded / 1000)} ${unit === 'g' ? 'кг' : 'л'}` : `${rounded} ${unit === 'g' ? 'г' : 'мл'}`;
    return `${approx ? '≈ ' : ''}${text}`;
  }
  function formatTotals(name, totals) {
    const amounts = new Map(totals);
    // A product measured both by weight and by volume gets one total.
    if (amounts.has('g') && amounts.has('ml')) {
      const target = LIQUID.test(lower(name)) ? 'ml' : 'g';
      const other = target === 'g' ? 'ml' : 'g';
      amounts.set(target, { value: amounts.get('g').value + amounts.get('ml').value, approx: true });
      amounts.delete(other);
    }
    return [...amounts].map(([unit, { value, approx }]) => {
      if (unit === 'g' || unit === 'ml') {
        const piece = unit === 'g' && PIECES[name];
        const count = piece ? Math.ceil(value / piece[0] - 0.15) || 1 : 0;
        const label = piece && (count === 1 ? piece[1].replace(/и$/, 'а') : piece[1]);
        return formatMetric(value, unit, approx) + (piece ? ` (около ${count} ${label})` : '');
      }
      const count = Math.ceil(value - 1e-6);
      return `${count} ${LABELS[unit][count === 1 ? 0 : 1]}`;
    }).join(' + ');
  }

  // Scales the recipe's own wording, for the cooking instructions.
  function scaleQuantity(quantity, factor) {
    const source = plainFractions(quantity).trim();
    const amount = parseQuantity(source);
    if (!amount || Math.abs(factor - 1) < 0.01) return String(quantity ?? '').trim();
    const value = amount.value * factor;
    const metric = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], l: ['ml', 1000] }[amount.unit];
    if (metric) return formatMetric(value * metric[1], metric[0], false);
    const quarter = Math.max(1, Math.round(value * 4));
    const whole = Math.floor(quarter / 4);
    const number = [whole || '', ['', '1/4', '1/2', '3/4'][quarter % 4]].filter(Boolean).join(' ');
    const label = { tbsp: 'с.л.', tsp: 'ч.л.' }[amount.unit] || (LABELS[amount.unit] && amount.unit !== 'jar' ? LABELS[amount.unit][quarter <= 4 ? 0 : 1] : amount.rest);
    return `${/^по /i.test(source) ? 'по ' : ''}${number} ${label}`.trim();
  }

  /* ---------- Lidl offers ---------- */
  // [ingredient, offer title, offer titles that only look similar]
  const OFFER_MATCHES = [
    ['кайма', 'кайма'], ['пилешко|пиле(?!\\p{L})', '(?:пилешк\\p{L}+|пиле) (?:филе|гърди|бут|месо|крил|пълн)|прясно пиле|цяло пиле', 'пушен|печен|салам|шунка'],
    ['пуешко|пуйка', '(?:цяла )?пуйка|пуешко (?:филе|месо)', 'шунка|салам'],
    ['свинско', 'свинск\\p{L}+ (?:врат|бонфиле|контрафиле|плешка|бут|месо|шол|каре)', 'джолан|желиран|топчета|пушен|печен|бекон|суше|кайма|пастърма'],
    ['свински пържоли', 'свинск\\p{L}+ (?:врат|контрафиле|пържол|каре)', 'пушен|пастърма'], ['телешко|говеждо', '(?:телешк|говежд)\\p{L}+ (?:месо|шол|бут|плешка|филе)', 'кайма|суше|брезаола|бургер|пастърма'],
    ['надениц', 'надениц'], ['кюфтета', 'кюфте|кебапче'], ['бекон', 'бекон'], ['шунка|слайс', 'шунка|прошуто кото', 'кроасан|пица|пура|закуска|топено'],
    ['риба тон', 'риба тон'], ['риба|сьомга|скумрия', 'сьомга|скумрия|(?:филе|прясна) .*риба|пъстърва', 'пушен|тон'],
    ['картофи', 'картофи', 'чипс|пюре|бланширани|замразени|пържени'], ['домати', 'домати', 'сок|нарязани|белени|консерв|сушени|сос|крем|топчета|чипс'], ['домати от консерва', 'домати (?:нарязани|белени)|(?:нарязани|белени) домати'],
    ['моркови', 'моркови'], ['лук', '(?:кромид|червен|пресен|жълт)?\\s?лук(?!\\p{L})', 'чипс|пържен|сос|праз'], ['чесън', 'чесън', 'багета|крем|сирене|сос|топчета'],
    ['чушки', 'чушк|червен пипер капия|капия', 'пукани|маринован|печени|кисел|туршия|крем|топчета|лют'], ['тиквички', 'тиквичк'], ['гъби', 'гъби|печурки', 'сос|супа|пица'],
    ['зеле', 'зеле(?!\\p{L})', 'кисело|брюкселско|салата'], ['кисело зеле', 'кисело зеле'], ['брюкселско зеле', 'брюкселско зеле'], ['карфиол', 'карфиол'], ['броколи', 'броколи'], ['спанак', 'спанак', 'баница'],
    ['краставици', 'краставиц', 'кисели'], ['готова салата|зелена салата|айсберг|салата', 'салата (?:айсберг|микс)|айсберг|салатен микс'], ['банани', 'банани', 'чипс'], ['ябълки', 'ябълки', 'райска|сок|оцет'], ['лимони', 'лимони', 'сок'],
    ['ориз', 'ориз', 'оризовк|мляко'], ['леща', 'леща'], ['боб', 'боб', 'бобър'], ['нахут', 'нахут'], ['фиде', 'фиде'], ['спагети|макарони|паста', 'спагети|макарони|пене(?!\\p{L})|фузили', 'сос'],
    ['брашно', 'брашно'], ['захар', 'захар', 'без'], ['олио', 'олио'], ['зехтин', 'зехтин', 'сос'], ['царевица', 'царевица', 'пуканки|чипс'], ['доматено пюре', 'доматено пюре|домати пюре|пасата'],
    ['червен пипер', 'червен пипер', 'уши|капия'], ['хляб', 'хляб', 'чипс'], ['кори за баница', 'точени кори|кори за баница'], ['тортила', 'тортил', 'чипс'], ['ньоки', 'ньоки'],
    ['яйца', 'яйца', 'шоколад|боядисв'], ['кисело мляко', 'кисело мляко'], ['прясно мляко', 'прясно мляко'], ['масло', 'краве масло', 'фъстъчено'], ['извара', 'извара', 'баница|крем'],
    ['бяло сирене', 'бяло.*сирене|сирене (?:от краве|дунавия)', 'синьо|френско|гръцко|крем|топено|чедър|баница|закуска'], ['кашкавал', 'кашкавал', 'кроасан|закуска|пура|пица|чипс|снакс'],
    ['крема сирене|крем сирене', 'крем сирене', 'топчета'], ['моцарела', 'моцарела', 'пица'], ['пармезан', 'пармезан|пармиджано|грана падано'], ['готварска сметана', 'сметана (?:за готвене|готварска)|готварска сметана'], ['сметана за разбиване', 'сметана за разбиване']
  ].map(([ingredient, offer, not]) => ({ ingredient: new RegExp(`^(?:${ingredient})`, 'u'), offer: word(offer), not: not && new RegExp(not, 'u') }));
  const FOOD = new Set(['meat', 'dairy', 'produce', 'bakery', 'pantry']);

  // The cheapest suitable offer for an ingredient, preferring a real discount.
  function createOfferFinder(offers) {
    const food = (offers || []).filter(offer => FOOD.has(offer.category)).map(offer => ({ offer, title: lower(offer.name) }));
    const cache = new Map();
    return ingredientName => {
      const name = lower(canonicalName(ingredientName));
      if (!cache.has(name)) {
        const rules = OFFER_MATCHES.filter(rule => rule.ingredient.test(name));
        // "Кисело зеле" and "Домати от консерва" have rules of their own; the longest rule wins.
        const rule = rules.sort((a, b) => name.match(b.ingredient)[0].length - name.match(a.ingredient)[0].length)[0];
        const found = rule ? food.filter(({ title }) => rule.offer.test(title) && !rule.not?.test(title)).map(({ offer }) => offer) : [];
        found.sort((a, b) => (b.discount > 0) - (a.discount > 0) || (a.unitPrice || Infinity) - (b.unitPrice || Infinity));
        cache.set(name, found[0] || null);
      }
      return cache.get(name);
    };
  }
  const OFFER_WEIGHT = { meat: 4, produce: 1.5, dairy: 1.5, pantry: 1.5, bakery: 1 };
  function offerScore(recipe, findOffer) {
    let score = 0;
    const used = new Set();
    for (const { name } of recipe.ingredients || []) {
      const offer = findOffer(name);
      if (!offer || used.has(offer)) continue;
      used.add(offer);
      score += (OFFER_WEIGHT[classify(canonicalName(name))] || 0) * (1 + (offer.discount || 0) / 50);
    }
    return Math.min(10, score);
  }

  /* ---------- Weekly menu ---------- */
  const PATTERNS = { 3: [[5, 5, 4]], 4: [[4, 4, 3, 3]], 5: [[4, 3, 3, 2, 2], [3, 3, 3, 3, 2]] };
  const BREAKFAST_PATTERN = [3, 2, 2];
  function shuffle(items, random) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function dishGroup(recipe) {
    const text = lower([recipe.name, ...(recipe.ingredients || []).map(item => item.name)].join(' '));
    if (word('риба|сьомг|скумри|тон(?!\\p{L})|скарид|fish|salmon|tuna|shrimp').test(text)) return 'fish';
    if (word('пиле|пуеш|chicken|turkey').test(text)) return 'poultry';
    if (word('кайма|смесена кайма|кюфте|кебапче|minced|ground').test(text)) return 'mince';
    if (word('свин|телеш|говеж|агнеш|надени|шунк|бекон|pork|beef|lamb|sausage|ham(?!\\p{L})|bacon').test(text)) return 'meat';
    if ((recipe.tags || []).includes('legumes')) return 'legumes';
    return 'vegetarian';
  }
  const hasTag = (recipe, ...tags) => tags.some(tag => (recipe.tags || []).includes(tag));
  // Dishes that are poor as leftovers.
  const bestFresh = recipe => hasTag(recipe, 'grill', 'pasta', 'salad') || /пица|ньоки|pizza/i.test(recipe.name);
  const isMain = recipe => ['lunch', 'dinner'].includes(recipe.category) && !hasTag(recipe, 'sweet');

  // promo: points for offers per recipe name.
  function scoreMains(runs, previous, { promo } = {}) {
    let score = 0;
    if (promo) for (const run of runs) score += 2 * (promo.get(run.recipe.name) || 0) * run.length / 4;
    let slot = 0;
    const groups = runs.map(run => dishGroup(run.recipe));
    runs.forEach((run, index) => {
      const day = Math.floor(slot / 2);
      // On working days cook in the evening and eat the rest the next day.
      if (slot % 2 === 0 && day > 0 && day < 5) score -= 8;
      if (index && groups[index] === groups[index - 1]) score -= 20;
      if (bestFresh(run.recipe)) score -= 5 * (run.length - 2);
      if (previous.has(run.recipe.name)) score -= 3;
      slot += run.length;
    });
    const count = test => runs.filter(test).length;
    score -= 4 * Math.max(0, count(run => hasTag(run.recipe, 'soup')) - 1);
    score -= 4 * Math.max(0, groups.filter(group => group === 'mince' || group === 'meat').length - Math.ceil(runs.length / 2));
    if (!groups.some(group => ['legumes', 'vegetarian'].includes(group))) score -= 5;
    const names = runs.map(run => run.recipe.name);
    score -= 20 * (names.length - new Set(names).size);
    // Two courgette dishes in one week are too similar even when their other products differ.
    const stems = names.flatMap(name => [...new Set(lower(name).split(/\s+/).filter(part => part.length > 5).map(part => part.slice(0, 6)))]);
    score -= 3 * (stems.length - new Set(stems).size);
    return score;
  }
  const isWeekendBreakfast = recipe => /баниц|палачин|мекиц|pancake/i.test(recipe.name);
  function scoreBreakfasts(runs, previous) {
    let day = 0;
    let score = 0;
    runs.forEach((run, index) => {
      for (let i = 0; i < run.length; i += 1) if (isWeekendBreakfast(run.recipe) !== (day + i >= 5)) score -= isWeekendBreakfast(run.recipe) ? 4 : 1;
      if (index && run.recipe.name === runs[index - 1].recipe.name) score -= 20;
      if (previous.has(run.recipe.name)) score -= 1;
      day += run.length;
    });
    return score;
  }
  function pickBest(pool, patterns, score, random) {
    let best;
    for (let attempt = 0; attempt < 1200; attempt += 1) {
      const lengths = shuffle(patterns[Math.floor(random() * patterns.length)], random);
      const recipes = shuffle(pool, random);
      const runs = lengths.map((length, index) => ({ recipe: recipes[index % recipes.length], length }));
      const total = score(runs) + random() * 2;
      if (!best || total > best.total) best = { runs, total };
    }
    return best.runs.flatMap(run => Array(run.length).fill(run.recipe.name));
  }
  const toPlan = (breakfasts, mains) => DAYS.map((day, index) => ({
    day, items: [['Закуска', breakfasts[index]], ['Обяд', mains[index * 2]], ['Вечеря', mains[index * 2 + 1]]]
  }));
  const isFullWeek = plan => Array.isArray(plan) && plan.length === 7 && plan.every(day => Array.isArray(day?.items) && day.items.length === 3 && day.items.every(item => Array.isArray(item) && item[1]));
  const planNames = plan => new Set(Array.isArray(plan) ? plan.flatMap(day => day.items.map(item => item[1])) : []);

  function createMenu(recipes, { cooks = 4, previous = null, offers = null, random = Math.random } = {}) {
    const breakfasts = recipes.filter(recipe => recipe.category === 'breakfast');
    const mains = recipes.filter(isMain);
    if (!breakfasts.length || !mains.length) return null;
    const used = planNames(previous);
    const findOffer = offers?.length && createOfferFinder(offers);
    const promo = findOffer && new Map(recipes.map(recipe => [recipe.name, offerScore(recipe, findOffer)]));
    return toPlan(
      pickBest(breakfasts, [BREAKFAST_PATTERN], runs => scoreBreakfasts(runs, used), random),
      pickBest(mains, PATTERNS[cooks] || PATTERNS[4], runs => scoreMains(runs, used, { promo }), random)
    );
  }

  // Main products in the brochure and how many of our dishes use each of them.
  const KEY_PRODUCTS = ['Кайма', 'Пилешко месо', 'Пуешко месо', 'Свинско месо', 'Телешко месо', 'Наденица', 'Риба', 'Риба тон', 'Картофи', 'Гъби', 'Зеле', 'Кисело зеле', 'Карфиол', 'Броколи', 'Спанак', 'Тиквички', 'Чушки', 'Леща', 'Боб', 'Нахут', 'Ориз', 'Спагети'];
  function coverage(recipes, offers) {
    const findOffer = createOfferFinder(offers);
    const mains = recipes.filter(isMain);
    return KEY_PRODUCTS.map(name => ({ name, offer: findOffer(name) })).filter(({ offer }) => offer).map(({ name, offer }) => ({
      name, offer, dishes: mains.filter(recipe => (recipe.ingredients || []).some(item => findOffer(item.name) === offer)).length
    }));
  }

  // Consecutive servings of the same dish are one cooking session.
  function groupRuns(names) {
    const runs = [];
    names.forEach((name, index) => {
      const last = runs.at(-1);
      if (last?.name === name) last.length += 1;
      else runs.push({ name, start: index, length: 1 });
    });
    return runs.map(run => ({ ...run, portions: run.length * PEOPLE }));
  }
  const mainNames = plan => plan.flatMap(day => [day.items[1][1], day.items[2][1]]);
  const breakfastNames = plan => plan.map(day => day.items[0][1]);
  const mainRuns = plan => groupRuns(mainNames(plan));
  const breakfastRuns = plan => groupRuns(breakfastNames(plan));

  function swapDish(plan, kind, start, recipes, { offers = null, random = Math.random } = {}) {
    const breakfast = kind === 'breakfast';
    const runs = breakfast ? breakfastRuns(plan) : mainRuns(plan);
    const target = runs.find(run => run.start === start);
    if (!target) return null;
    const byName = new Map(recipes.map(recipe => [recipe.name, recipe]));
    const inUse = new Set(runs.map(run => run.name));
    const pool = recipes.filter(recipe => (breakfast ? recipe.category === 'breakfast' : isMain(recipe)) && !inUse.has(recipe.name));
    const findOffer = offers?.length && createOfferFinder(offers);
    const promo = findOffer && new Map(pool.map(recipe => [recipe.name, offerScore(recipe, findOffer)]));
    let best;
    for (const recipe of pool) {
      const candidate = runs.map(run => ({ length: run.length, recipe: run === target ? recipe : byName.get(run.name) || { name: run.name } }));
      const total = (breakfast ? scoreBreakfasts : scoreMains)(candidate, new Set(), { promo }) + random() * 8;
      if (!best || total > best.total) best = { total, name: recipe.name };
    }
    if (!best) return null;
    const names = runs.flatMap(run => Array(run.length).fill(run === target ? best.name : run.name));
    return breakfast ? toPlan(names, mainNames(plan)) : toPlan(breakfastNames(plan), names);
  }

  /* ---------- Prices from the brochure ---------- */
  const priceOf = offer => offer?.priceValue || Number(String(offer?.price || '').replace(/[^\d,.]/g, '').replace(',', '.')) || 0;
  // What one price buys: a pack of some size, or a kilogram / piece of loose goods.
  function packOf(offer) {
    const text = `${offer.measure || ''} ${offer.name || ''}`.toLocaleLowerCase('bg');
    const perKilo = /цена за (?:kg|кг)/.test(text) || /^(?:kg|кг)\.?$/.test(String(offer.measure || '').trim().toLocaleLowerCase('bg'));
    const found = text.match(/(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|кг|ml|мл|g|г|l|л|бр)(?![a-zа-я])/);
    const factor = { kg: 1000, кг: 1000, l: 1000, л: 1000 }[found?.[3]] || 1;
    const size = found ? (Number(found[1]) || 1) * Number(found[2].replace(',', '.')) * factor : 0;
    const unit = found?.[3] === 'бр' ? 'piece' : 'g';
    if (perKilo) return { perKilo, unit: 'g', size: unit === 'g' ? size : 0 };
    return size ? { unit, size } : { unit: 'piece', size: 1 };
  }
  // Whole packs for packed goods, exact weight for loose ones. Millilitres count as grams.
  function estimateCost(name, totals, offer) {
    const price = priceOf(offer);
    if (!price) return null;
    const pack = packOf(offer);
    let need = (totals.get('g')?.value || 0) + (totals.get('ml')?.value || 0);
    let packs = 1;
    if (pack.unit === 'piece') {
      need = need && PIECES[name] ? need / PIECES[name][0] : 0;
      need += totals.get('piece')?.value || 0;
    }
    if (pack.perKilo && !pack.size) return { total: price * (need || 1000) / 1000, packs: 0, price };
    // A few grams over a pack are not worth another one.
    if (need) packs = Math.max(1, Math.ceil(need / pack.size - 0.05));
    else packs = Math.max(1, Math.ceil((totals.get('pack')?.value || 0) + (totals.get('jar')?.value || 0)));
    return pack.perKilo ? { total: price * packs * pack.size / 1000, packs: 0, price } : { total: price * packs, packs, price };
  }
  // The bill for a list. Spices are left out: most of them are already at home.
  function estimateBill(items) {
    const counted = items.filter(item => item.category !== 'spices');
    const sum = list => list.reduce((total, item) => total + (item.cost?.total || 0), 0);
    return { total: sum(counted), left: sum(counted.filter(item => !item.done)), priced: counted.filter(item => item.cost).length, unpriced: counted.filter(item => !item.cost).map(item => item.name) };
  }

  /* ---------- Shopping list for the whole week ---------- */
  function buildShopping(plan, recipes, offers = null) {
    const findOffer = offers?.length ? createOfferFinder(offers) : () => null;
    const byName = new Map(recipes.map(recipe => [recipe.name, recipe]));
    const rows = new Map();
    const missing = [];
    for (const run of [...breakfastRuns(plan), ...mainRuns(plan)]) {
      const recipe = byName.get(run.name);
      if (!recipe?.ingredients?.length) { if (!missing.includes(run.name)) missing.push(run.name); continue; }
      const factor = run.portions / (recipe.servings || PEOPLE);
      for (const ingredient of recipe.ingredients) for (const part of splitNames(ingredient.name)) {
        const name = canonicalName(part);
        if (/^(?:вода|water)$/i.test(name)) continue;
        const row = rows.get(name) || { id: lower(name), name, category: classify(name), totals: new Map(), note: '', dishes: new Set() };
        const amount = measure(part, ingredient.quantity);
        if (amount) {
          const total = row.totals.get(amount.unit) || { value: 0, approx: false };
          row.totals.set(amount.unit, { value: total.value + amount.value * factor, approx: total.approx || amount.approx });
        } else row.note ||= String(ingredient.quantity || '').trim();
        row.dishes.add(run.name);
        rows.set(name, row);
      }
    }
    const items = [...rows.values()].map(row => ({ row, offer: findOffer(row.name) })).map(({ row, offer }) => ({ id: row.id, name: row.name, category: row.category, quantity: row.totals.size ? formatTotals(row.name, row.totals) : row.note, dishes: [...row.dishes], offer, cost: offer ? estimateCost(row.name, row.totals, offer) : null }));
    items.sort((a, b) => a.name.localeCompare(b.name, 'bg'));
    return { items, missing };
  }

  // The page applies a change at once with the same rules the server uses (api/weeks.js).
  function applyWeekOp(week, op) {
    const without = (list, id) => list.filter(value => value !== id);
    switch (op.type) {
      case 'check': return { ...week, checked: op.done ? [...without(week.checked, op.id), op.id] : without(week.checked, op.id) };
      case 'add': return week.items.some(item => item.id === op.item.id) ? week : { ...week, items: [...week.items, op.item] };
      case 'remove': return { ...week, items: week.items.filter(item => item.id !== op.id), checked: without(week.checked, op.id) };
      case 'uncheck': return { ...week, checked: [] };
      case 'plan': {
        if (op.onlyIfEmpty && week.plan) return week;
        const key = JSON.stringify;
        const archive = !op.minor && week.plan && key(week.plan) !== key(op.plan);
        const others = (week.history || []).filter(entry => key(entry.plan) !== key(op.plan) && !(archive && key(entry.plan) === key(week.plan)));
        const history = archive ? [{ plan: week.plan, cooks: week.cooks, checked: week.checked, at: new Date().toISOString() }, ...others].slice(0, 10) : others;
        return { ...week, plan: op.plan, cooks: op.cooks, checked: op.checked || [], history };
      }
      default: return week;
    }
  }

  globalThis.OurWeek = { applyWeekOp, estimateCost, estimateBill, PEOPLE, DAYS, CATEGORIES, classify, canonicalName, measure, scaleQuantity, createMenu, swapDish, mainRuns, breakfastRuns, isFullWeek, planNames, buildShopping, dishGroup, coverage, createOfferFinder };
})();
