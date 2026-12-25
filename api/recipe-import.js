import https from 'node:https';
import dns from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blocked = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4]
]) blocked.addSubnet(network, prefix, 'ipv4');

function importError(message, statusCode = 422) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function fail(message, statusCode) {
  throw importError(message, statusCode);
}

function isPublicAddress(address, family) {
  if (family === 4) return !blocked.check(address, 'ipv4');
  const normalized = address.toLowerCase();
  return /^[23]/.test(normalized) && !normalized.startsWith('2001:db8:') && !normalized.startsWith('::ffff:');
}

async function validateUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) fail('Линкът е невалиден или е прекалено дълъг.', 400);
  let url;
  try { url = new URL(value); } catch { fail('Постави пълен HTTPS линк към рецептата.', 400); }
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) {
    fail('За импортиране се поддържат публични HTTPS адреси.', 400);
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname || hostname === 'localhost' || /\.(?:localhost|local|internal|test|invalid|example)$/.test(hostname) || isIP(hostname)) {
    fail('Адресът трябва да е публичен интернет сайт.', 400);
  }
  let records;
  try { records = await dns.lookup(hostname, { all: true, verbatim: true }); }
  catch { fail('Не успях да намеря сайта. Провери линка и опитай отново.', 422); }
  if (!records.length || records.some(record => !isPublicAddress(record.address, record.family))) {
    fail('Сайтът не може да бъде достъпен от защитения импорт.', 400);
  }
  return { url, address: records[0].address, family: records[0].family };
}

async function fetchPage(value, redirects = 0) {
  const { url, address, family } = await validateUrl(value);
  if (redirects > 4) fail('Сайтът пренасочва твърде много пъти.', 422);
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: { 'User-Agent': 'OurWeekRecipeImporter/1.0 (+https://argurios9221.github.io/OurWeek/)', Accept: 'text/html,application/xhtml+xml' },
      // Connect only to the address that was checked. Newer Node versions ask for a list.
      lookup: (_hostname, options, callback) => options.all ? callback(null, [{ address, family }]) : callback(null, address, family),
      timeout: 12000
    }, response => {
      if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
        response.resume();
        let next;
        try { next = new URL(response.headers.location, url).toString(); }
        catch { reject(importError('Сайтът пренасочва към невалиден адрес.')); return; }
        fetchPage(next, redirects + 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        const error = new Error(`Сайтът отговори със статус ${response.statusCode}.`);
        error.statusCode = 422;
        reject(error);
        return;
      }
      const contentType = String(response.headers['content-type'] || '').toLowerCase();
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
        response.resume();
        const error = new Error('Линкът не води към HTML страница с рецепта.');
        error.statusCode = 422;
        reject(error);
        return;
      }
      const maxBytes = 2 * 1024 * 1024;
      if (Number(response.headers['content-length'] || 0) > maxBytes) {
        response.destroy();
        const error = new Error('Страницата е прекалено голяма за импортиране.');
        error.statusCode = 422;
        reject(error);
        return;
      }
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) {
          response.destroy();
          const error = new Error('Страницата е прекалено голяма за импортиране.');
          error.statusCode = 422;
          reject(error);
        } else chunks.push(chunk);
      });
      response.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8'), finalUrl: url.toString() }));
      response.on('error', () => reject(importError('Връзката със сайта прекъсна. Опитай отново.')));
    });
    request.on('timeout', () => request.destroy(new Error('Връзката със сайта изтече по време.')));
    request.on('error', () => reject(importError('Сайтът не отговаря. Опитай отново след малко.')));
  });
}

function findRecipeNodes(value, output = [], depth = 0) {
  if (!value || depth > 16) return output;
  if (Array.isArray(value)) { for (const child of value) findRecipeNodes(child, output, depth + 1); return output; }
  if (typeof value !== 'object') return output;
  const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
  if (types.some(type => String(type).toLowerCase().split(/[\/#]/).pop() === 'recipe')) output.push(value);
  for (const child of Object.values(value)) if (child && typeof child === 'object') findRecipeNodes(child, output, depth + 1);
  return output;
}

function cleanText(value) {
  return String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/\s+/g, ' ').trim();
}

function flattenInstructions(value) {
  if (!value) return [];
  if (typeof value === 'string') return [cleanText(value)].filter(Boolean);
  if (Array.isArray(value)) return value.flatMap(flattenInstructions);
  if (typeof value === 'object') {
    if (value.itemListElement) return flattenInstructions(value.itemListElement);
    return [cleanText(value.text || value.name || value.description)].filter(Boolean);
  }
  return [];
}

// Some sites publish the whole method as one text; keep all of it, in steps of up to 1000 characters.
export function splitLongStep(step) {
  const steps = [];
  let current = '';
  for (const sentence of step.length > 1000 ? step.split(/(?<=[.!?])\s+/) : [step]) {
    for (let rest = sentence; rest; rest = rest.slice(1000)) {
      const piece = rest.slice(0, 1000);
      if (current && current.length + piece.length + 1 > 1000) { steps.push(current); current = ''; }
      current = current ? `${current} ${piece}` : piece;
    }
  }
  return current ? [...steps, current] : steps;
}

// \b does not work after Cyrillic letters, so the end of a unit is checked with \p{L}.
const quantityPattern = /^((?:\d+\s+\d+\/\d+|\d+\/\d+|\d+\s*[½¼¾⅓⅔]|[½¼¾⅓⅔]|\d+(?:[.,]\d+)?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?)?)\s*(?:(?:kg|mg|ml|cl|g|l|oz|lbs?|cups?|tablespoons?|teaspoons?|tbsp|tsp|cloves?|грама?|гр|кг|мг|мл|г|л|ч\.\s?ч|ч\.\s?л|с\.\s?л|бр|броя|скилидк[аи]|връзк[аи]|пакет[аи]?|опаковк[аи]|фили[яи]|чаш[аи])(?!\p{L})\.?)?)(?:\s+(?:of|от)(?!\p{L}))?\s+(.+)$/iu;

export function parseIngredient(value) {
  const text = cleanText(value);
  const match = text.match(quantityPattern);
  return match ? { name: cleanText(match[2]).slice(0, 100), quantity: cleanText(match[1]).slice(0, 60) } : { name: text.slice(0, 100), quantity: '' };
}

const meatPattern = /chicken|turkey|pork|beef|lamb|veal|\bham\b|bacon|sausage|salami|mince|fish|salmon|tuna|shrimp|prawn|anchov|пиле|пуеш|свин|телеш|говеж|агне|кайма|шунк|бекон|салам|надени|колбас|кюфте|кебапче|месо(?!\p{L})|риба|сьомг|скумри|скарид|(?<!\p{L})тон(?!\p{L})/u;

export function inferTags(recipe, ingredients) {
  const text = `${recipe.name || ''} ${recipe.recipeCategory || ''} ${recipe.keywords || ''} ${ingredients.map(item => item.name).join(' ')}`.toLocaleLowerCase();
  const tags = [];
  const add = (tag, pattern) => { if (pattern.test(text)) tags.push(tag); };
  add('chicken', /chicken|пилеш|пиле/); add('pork', /pork|свинск|свин/); add('beef', /beef|говежд|телешк/);
  add('fish', /fish|salmon|tuna|риба|сьомга|(?<!\p{L})тон(?!\p{L})/u); add('salad', /salad|салат/); add('soup', /soup|супа/);
  add('grill', /grill|grilled|barbecue|скара|грил/); add('legumes', /bean|lentil|chickpea|боб|леща|нахут/);
  add('pasta', /pasta|noodle|макарон|паста|спагети/); add('sweet', /dessert|cake|cookie|sweet|торта|сладкиш|бисквит|сладк|палачин/);
  if (!meatPattern.test(text)) tags.push('vegetarian');
  return [...new Set(tags.length ? tags : ['other'])];
}

export async function importRecipeFromUrl(sourceUrl, category) {
  const { html, finalUrl } = await fetchPage(sourceUrl);
  const blocks = [...html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json(?:;[^"']*)?["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
  const candidates = [];
  for (const block of blocks) {
    try { findRecipeNodes(JSON.parse(block[1].trim()), candidates); } catch { /* Skip malformed metadata blocks. */ }
  }
  const recipe = candidates.find(item => item.name && Array.isArray(item.recipeIngredient) && item.recipeIngredient.length && flattenInstructions(item.recipeInstructions).length);
  if (!recipe) fail('Не открих структурирани продукти и начин на приготвяне на тази страница. Опитай линк към самата рецепта или добави ястието ръчно.', 422);
  const ingredients = recipe.recipeIngredient.map(parseIngredient).filter(item => item.name).slice(0, 100);
  const instructions = flattenInstructions(recipe.recipeInstructions).flatMap(splitLongStep).slice(0, 60);
  if (!ingredients.length || !instructions.length) fail('Страницата няма достатъчно данни за продуктите и приготвянето.', 422);
  const name = cleanText(recipe.name).slice(0, 120);
  const source = finalUrl.slice(0, 300);
  const servingsValue = Array.isArray(recipe.recipeYield) ? recipe.recipeYield[0] : recipe.recipeYield;
  const servings = Math.min(30, Math.max(1, Number(String(servingsValue || '').match(/\d+/)?.[0] || 2)));
  return { name, category, tags: inferTags(recipe, ingredients), ingredients, instructions, servings, source };
}
