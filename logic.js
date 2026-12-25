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

  function scoreMains(runs, previous) {
    let score = 0;
    let slot = 0;
    const groups = runs.map(run => dishGroup(run.recipe));
    runs.forEach((run, index) => {
      const day = Math.floor(slot / 2);
      // On working days cook in the evening and eat the rest the next day.
      if (slot % 2 === 0 && day > 0 && day < 5) score -= 3;
      if (index && groups[index] === groups[index - 1]) score -= 6;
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
    for (let attempt = 0; attempt < 400; attempt += 1) {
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
  const planNames = plan => new Set(isFullWeek(plan) ? plan.flatMap(day => day.items.map(item => item[1])) : []);

  function createMenu(recipes, { cooks = 4, previous = null, random = Math.random } = {}) {
    const breakfasts = recipes.filter(recipe => recipe.category === 'breakfast');
    const mains = recipes.filter(isMain);
    if (!breakfasts.length || !mains.length) return null;
    const used = planNames(previous);
    return toPlan(
      pickBest(breakfasts, [BREAKFAST_PATTERN], runs => scoreBreakfasts(runs, used), random),
      pickBest(mains, PATTERNS[cooks] || PATTERNS[4], runs => scoreMains(runs, used), random)
    );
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

  function swapDish(plan, kind, start, recipes, random = Math.random) {
    const breakfast = kind === 'breakfast';
    const runs = breakfast ? breakfastRuns(plan) : mainRuns(plan);
    const target = runs.find(run => run.start === start);
    if (!target) return null;
    const byName = new Map(recipes.map(recipe => [recipe.name, recipe]));
    const inUse = new Set(runs.map(run => run.name));
    const pool = recipes.filter(recipe => (breakfast ? recipe.category === 'breakfast' : isMain(recipe)) && !inUse.has(recipe.name));
    let best;
    for (const recipe of pool) {
      const candidate = runs.map(run => ({ length: run.length, recipe: run === target ? recipe : byName.get(run.name) || { name: run.name } }));
      const total = (breakfast ? scoreBreakfasts : scoreMains)(candidate, new Set()) + random() * 8;
      if (!best || total > best.total) best = { total, name: recipe.name };
    }
    if (!best) return null;
    const names = runs.flatMap(run => Array(run.length).fill(run === target ? best.name : run.name));
    return breakfast ? toPlan(names, mainNames(plan)) : toPlan(breakfastNames(plan), names);
  }

  /* ---------- Shopping list for the whole week ---------- */
  function buildShopping(plan, recipes) {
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
    const items = [...rows.values()].map(row => ({ id: row.id, name: row.name, category: row.category, quantity: row.totals.size ? formatTotals(row.name, row.totals) : row.note, dishes: [...row.dishes] }));
    items.sort((a, b) => a.name.localeCompare(b.name, 'bg'));
    return { items, missing };
  }

  globalThis.OurWeek = { PEOPLE, DAYS, CATEGORIES, classify, canonicalName, measure, scaleQuantity, createMenu, swapDish, mainRuns, breakfastRuns, isFullWeek, planNames, buildShopping, dishGroup };
})();
