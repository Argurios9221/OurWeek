const L = window.OurWeek;
const $ = selector => document.querySelector(selector);
const OLD_KEY = 'our-week-v2';
const STATE_KEY = 'our-week-v3';
const RECIPES_KEY = 'our-week-recipes';
const TOKEN_KEY = 'ourweek-token';
const apiBase = (window.OURWEEK_API_URL || '').replace(/\/$/, '');
const mealLabels = { breakfast: 'Закуска', lunch: 'Обяд', dinner: 'Вечеря' };
const tagLabels = Object.fromEntries([...document.querySelectorAll('#filterTag option')].filter(option => option.value).map(option => [option.value, option.textContent]));
const offerLabels = { produce: 'Плодове и зеленчуци', meat: 'Месо и риба', dairy: 'Млечни и яйца', bakery: 'Хляб и печива', pantry: 'Основни храни и замразени', drinks: 'Напитки', household: 'За дома и лична грижа', other: 'Други оферти' };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function readStored(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
// weeks: copy of the shared weeks; outbox: changes not yet confirmed by the server; saved: menus from the old version.
const state = { weeks: {}, outbox: [], saved: [], cooks: 4, ...readStored(STATE_KEY, {}) };
let recipes = readStored(RECIPES_KEY, []);
let recipesReady = recipes.length > 0;
let recipesLoaded = false;
let offers = null;
let weekend = null;
let token = localStorage.getItem(TOKEN_KEY) || '';
const openRecipes = new Set();
const save = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));

/* ---------- Weeks ---------- */
const isoDate = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function monday(offset = 0) {
  const date = new Date();
  return isoDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() - (date.getDay() + 6) % 7 + offset * 7));
}
const dateRange = (from, to) => {
  const format = date => date.toLocaleDateString('bg-BG', { day: 'numeric', month: 'long' });
  return isoDate(from) === isoDate(to) ? format(from) : from.getMonth() === to.getMonth() ? `${from.getDate()}–${format(to)}` : `${format(from)} – ${format(to)}`;
};
const weekDates = id => { const from = new Date(`${id}T12:00:00`); return dateRange(from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6, 12)); };
const shortDates = id => { const from = new Date(`${id}T12:00:00`); return [from, new Date(from.getFullYear(), from.getMonth(), from.getDate() + 6)].map(date => `${date.getDate()}.${String(date.getMonth() + 1).padStart(2, '0')}`).join(' – '); };
let selected = '';
let weeksReady = false;
// The brochure covers the coming weekend, so its products are for the week after it.
const weekId = () => monday(selected === 'this' ? 0 : 1);
const emptyWeek = id => ({ _id: id, checked: [], items: [] });
const weekOf = id => state.weeks[id] || emptyWeek(id);
const planOf = id => { const { plan } = weekOf(id); return L.isFullWeek(plan) ? plan : null; };
const currentPlan = () => planOf(weekId());
const weekOffers = (id = weekId()) => (id === monday(1) ? offers : null);
const weekCooks = () => weekOf(weekId()).cooks || state.cooks;
function defaultWeek() {
  const day = new Date().getDay();
  return day >= 1 && day <= 4 && planOf(monday()) ? 'this' : 'next';
}

/* Changes show at once and are sent in order; without a connection they wait. */
function change(ops, id = weekId()) {
  for (const op of [ops].flat()) {
    state.weeks[id] = L.applyWeekOp(weekOf(id), op);
    state.outbox.push({ id, op });
  }
  save();
  renderAll();
  sync();
}
function receive(weeks) {
  const before = JSON.stringify(state.weeks);
  const next = Object.fromEntries(weeks.map(week => [week._id, week]));
  for (const { id, op } of state.outbox) next[id] = L.applyWeekOp(next[id] || emptyWeek(id), op);
  state.weeks = next;
  save();
  return JSON.stringify(next) !== before;
}
let syncing;
function sync(pull = false) {
  if (!token) return Promise.resolve();
  if (syncing) { syncing.again = true; syncing.pull ||= pull; return syncing.promise; }
  const job = { pull, again: false };
  syncing = job;
  job.promise = runSync(job).finally(() => { syncing = undefined; });
  return job.promise;
}
async function runSync(job) {
  let changed = false;
  try {
    do {
      job.again = false;
      while (state.outbox.length) {
        const { id } = state.outbox[0];
        const end = state.outbox.findIndex(entry => entry.id !== id);
        const batch = state.outbox.slice(0, end < 0 ? 100 : Math.min(end, 100));
        try {
          const week = await api(`/api/weeks/${id}`, { method: 'POST', quiet: true, body: JSON.stringify({ ops: batch.map(entry => entry.op) }) });
          state.outbox.splice(0, batch.length);
          changed = receive([...Object.values(state.weeks).filter(item => item._id !== id), week]) || changed;
        } catch (error) {
          if (error.status !== 400) throw error;
          // The server will never accept these, so do not block the changes after them.
          state.outbox.splice(0, batch.length);
          job.pull = true;
          save();
          toast('Една промяна не беше приета от сървъра.');
        }
      }
      if (job.pull) { job.pull = false; changed = receive(await api('/api/weeks', { quiet: true })) || changed; weeksReady = true; }
    } while (job.again || state.outbox.length);
    $('#offline').hidden = true;
  } catch (error) {
    if (error.status !== 401) $('#offline').hidden = false;
  }
  if (!token) return;
  if (weeksReady && !selected) { selected = defaultWeek(); changed = true; }
  if (changed) renderAll();
  ensureMenu();
}
setInterval(() => { if (token && document.visibilityState === 'visible') sync(true); }, 15000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(true); });
addEventListener('online', () => sync(true));

let pending = 0;
function track(step) {
  pending += step;
  $('#progress').hidden = pending === 0;
}
async function withBusy(button, label, work) {
  const text = button.textContent;
  button.disabled = true;
  button.classList.add('busy');
  button.textContent = label;
  try { return await work(); } finally { button.disabled = false; button.classList.remove('busy'); button.textContent = text; }
}
const skeleton = (count, className) => `<div class="${className}" aria-busy="true">${'<div class="skeleton"></div>'.repeat(count)}</div>`;

async function api(path, { quiet = false, ...options } = {}) {
  const headers = { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) };
  if (!quiet) track(1);
  try {
    let response;
    // The free server can take about a minute to wake up.
    try { response = await fetch(apiBase + path, { ...options, headers, signal: AbortSignal.timeout(120000) }); }
    catch { throw new Error('Няма връзка със сървъра. Провери интернет и опитай отново.'); }
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.error || `Грешка от сървъра (${response.status}).`);
      error.status = response.status;
      if (response.status === 401 && path !== '/api/auth/login') endSession('Сесията е изтекла. Влез отново.');
      throw error;
    }
    return data;
  } finally { if (!quiet) track(-1); }
}

let toastTimer;
function toast(message, action, onAction) {
  const root = $('#toast');
  root.querySelector('span').textContent = message;
  const button = root.querySelector('button');
  button.hidden = !action;
  button.textContent = action || '';
  button.onclick = () => { root.hidden = true; onAction?.(); };
  root.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { root.hidden = true; }, action ? 9000 : 3000);
}

/* ---------- Menu ---------- */
const lowerDay = day => L.DAYS[day].toLocaleLowerCase('bg');
// Ticks stay for products whose amount is the same in the new menu.
function keptChecks(plan) {
  const { checked, items } = weekOf(weekId());
  const amounts = list => new Map(L.buildShopping(list, recipes).items.map(item => [item.id, item.quantity]));
  const [before, after] = [amounts(currentPlan()), amounts(plan)];
  return checked.filter(id => items.some(item => item.id === id) || (after.has(id) && after.get(id) === before.get(id)));
}
function setPlan(plan, message, { cooks = weekCooks(), minor = false, checked: ticks = [] } = {}) {
  const id = weekId();
  const { plan: oldPlan, checked, cooks: oldCooks } = weekOf(id);
  if (!currentPlan()) return change({ type: 'plan', plan, cooks });
  change({ type: 'plan', plan, cooks, minor, checked: [...new Set([...keptChecks(plan), ...ticks])] });
  toast(message, 'Върни', () => { state.cooks = oldCooks || state.cooks; change({ type: 'plan', plan: oldPlan, cooks: oldCooks, checked, minor: true }, id); });
}
function makePlan(cooks) {
  const before = new Date(`${weekId()}T12:00:00`);
  before.setDate(before.getDate() - 7);
  const recent = [...(planOf(isoDate(before)) || []), ...(currentPlan() || [])];
  return L.createMenu(recipes, { cooks, previous: recent.length ? recent : null, offers: weekOffers() });
}
// The coming week gets its menu from the brochure without asking.
function ensureMenu() {
  if (!token || !weeksReady || !recipesLoaded || !offers?.length || selected !== 'next' || currentPlan()) return;
  const cooks = weekCooks();
  const plan = makePlan(cooks);
  if (plan) change({ type: 'plan', plan, cooks, onlyIfEmpty: true });
}
function renderWeekSwitch() {
  for (const root of document.querySelectorAll('.week-switch')) root.innerHTML = [['this', 'Тази седмица', 0], ['next', 'Следващата', 1]].map(([key, label, offset]) => `<button data-week="${key}" aria-pressed="${(selected || 'next') === key}"><strong>${label}</strong><span>${shortDates(monday(offset))}</span></button>`).join('');
}
document.addEventListener('click', event => {
  const button = event.target.closest('.week-switch button');
  if (!button) return;
  selected = button.dataset.week;
  renderAll();
  ensureMenu();
});
function dealsFor(name, finder) {
  const recipe = recipes.find(item => item.name === name);
  if (!recipe || !finder) return '';
  const deals = new Map();
  for (const item of recipe.ingredients || []) { const offer = finder(item.name); if (offer?.discount && !deals.has(offer.url)) deals.set(offer.url, { name: L.canonicalName(item.name), offer }); }
  // Show what matters in the dish first: meat, then the rest, then flour, oil and the like.
  const rank = ({ name: product }) => ({ meat: 0, pantry: 2, spices: 3 }[L.classify(product)] ?? 1);
  const top = [...deals.values()].sort((a, b) => rank(a) - rank(b) || b.offer.discount - a.offer.discount).slice(0, 2);
  return top.length ? `<p class="deals">${top.map(({ name: product, offer }) => `<span>${escapeHtml(product)} ${discountTag(offer)}</span>`).join('')}</p>` : '';
}
function renderReuse(id) {
  const weeks = Object.keys(state.weeks).filter(key => key !== id && planOf(key)).sort().reverse();
  $('#reuse').innerHTML = '<option value="">Избери</option>' + weeks.map(key => `<option value="week:${key}">${weekDates(key)}</option>`).join('') + state.saved.map((item, index) => `<option value="saved:${index}">${escapeHtml(item.name)}</option>`).join('');
  $('#reuse').closest('label').hidden = !weeks.length && !state.saved.length;
}
// Menus that were replaced this week, newest first.
function renderHistory(id) {
  const history = (weekOf(id).history || []).filter(entry => L.isFullWeek(entry.plan));
  $('#history').hidden = !history.length;
  $('#historyTitle').textContent = `По-ранни менюта (${history.length})`;
  $('#historyList').innerHTML = history.map((entry, index) => {
    const time = new Date(entry.at).toLocaleString('bg-BG', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const bought = entry.checked?.length ? `, с ${entry.checked.length} ${entry.checked.length === 1 ? 'отметка' : 'отметки'} в списъка` : '';
    return `<article><p>Сменено на ${time}${bought}</p><ul>${L.mainRuns(entry.plan).map(run => `<li><b>${L.DAYS[Math.floor(run.start / 2)]}, ${run.start % 2 ? 'вечеря' : 'обяд'}</b>${escapeHtml(run.name)}</li>`).join('')}</ul><p>Закуски: ${escapeHtml(L.breakfastRuns(entry.plan).map(run => run.name).join(', '))}</p><button class="secondary" data-index="${index}">Върни това меню</button></article>`;
  }).join('');
}
$('#historyList').onclick = event => {
  const index = event.target.closest('button')?.dataset.index;
  const entry = index !== undefined && (weekOf(weekId()).history || []).filter(item => L.isFullWeek(item.plan))[index];
  if (!entry) return;
  $('#history').open = false;
  setPlan(structuredClone(entry.plan), 'Менюто е върнато.', { cooks: entry.cooks, checked: entry.checked });
};
function renderMenu() {
  renderWeekSwitch();
  const id = weekId();
  const plan = currentPlan();
  const active = weekOffers(id);
  const loading = !recipesReady || !weeksReady || (selected !== 'this' && offersLoading);
  const failed = !$('#offline').hidden;
  $('#generate').disabled = !recipesReady;
  $('#generate').textContent = plan ? 'Ново меню' : 'Направи меню';
  $('#cooks').value = weekCooks();
  renderReuse(id);
  renderHistory(id);
  if (!plan) {
    const waiting = loading && !failed;
    $('#weekSummary').textContent = waiting ? 'Подготвям менюто по промоциите в Lidl…' : !recipes.length ? 'Добави поне една закуска и едно основно ястие в „Рецепти“.' : 'Още няма меню за тази седмица.';
    $('#weekOffers').textContent = '';
    $('#week').innerHTML = waiting ? skeleton(7, 'week-skeleton') : '';
    return;
  }
  const mains = L.mainRuns(plan);
  const breakfasts = L.breakfastRuns(plan);
  const promoted = active ? L.buildShopping(plan, recipes, active).items.filter(item => item.offer).length : 0;
  $('#weekOffers').textContent = selected === 'this' ? '' : active ? `По промоциите за ${weekendText()}: ${promoted} продукта от брошурата` : offersLoading ? 'Гледам промоциите в Lidl…' : 'Офертите не са заредени.';
  const free = L.DAYS.map((_, day) => day).filter(day => !mains.some(run => Math.floor(run.start / 2) === day)).map(lowerDay);
  $('#weekSummary').textContent = `Готвите ${mains.length} пъти.${free.length ? ` Без готвене: ${free.join(', ')}.` : ''}`;
  const finder = active?.length ? L.createOfferFinder(active) : null;
  const cell = (label, kind, run, slot) => {
    const start = run.start === slot;
    const cook = kind === 'main' && start;
    const dish = `<button class="dish" data-name="${escapeHtml(run.name)}">${escapeHtml(run.name)}</button>`;
    const detail = cook ? `<p class="cook-note">Готвене, ${run.portions} порции</p>${dealsFor(run.name, finder)}` : kind === 'main' ? `<p>Сготвено ${Math.floor(run.start / 2) === Math.floor(slot / 2) ? 'на обяд' : `в${lowerDay(Math.floor(run.start / 2)).startsWith('в') ? 'ъв' : ''} ${lowerDay(Math.floor(run.start / 2))}`}</p>` : '';
    return `<div class="meal${cook ? ' cook' : start ? '' : ' again'}"><span class="type">${label}</span><div>${dish}${detail}</div>${start ? `<button class="swap" data-kind="${kind}" data-start="${run.start}" aria-label="Смени ${escapeHtml(run.name)}">Смени</button>` : ''}</div>`;
  };
  const at = (runs, slot) => runs.find(run => slot >= run.start && slot < run.start + run.length);
  const first = new Date(`${id}T12:00:00`);
  $('#week').innerHTML = `<div class="week-labels" aria-hidden="true"><span></span><span>Закуска</span><span>Обяд</span><span>Вечеря</span></div>` + L.DAYS.map((name, day) => {
    const date = new Date(first.getFullYear(), first.getMonth(), first.getDate() + day, 12);
    const today = isoDate(date) === isoDate(new Date());
    return `<section class="day${today ? ' today' : ''}"><h2>${name}<span>${today ? 'днес, ' : ''}${date.toLocaleDateString('bg-BG', { day: 'numeric', month: 'long' })}</span></h2>${cell('Закуска', 'breakfast', at(breakfasts, day), day)}${cell('Обяд', 'main', at(mains, day * 2), day * 2)}${cell('Вечеря', 'main', at(mains, day * 2 + 1), day * 2 + 1)}</section>`;
  }).join('');
}
$('#week').onclick = event => {
  const dish = event.target.closest('.dish');
  if (dish) {
    openRecipes.add(dish.dataset.name);
    for (const id of ['#filterCategory', '#filterTag']) $(id).value = '';
    $('#filterScope').value = 'week';
    showTab('recipes');
    [...document.querySelectorAll('.recipe-card')].find(card => card.dataset.name === dish.dataset.name)?.scrollIntoView({ block: 'start' });
    return;
  }
  const swap = event.target.closest('.swap');
  if (!swap) return;
  const plan = L.swapDish(currentPlan(), swap.dataset.kind, Number(swap.dataset.start), recipes, { offers: weekOffers() });
  if (plan) setPlan(plan, 'Ястието е сменено.', { minor: true });
  else toast('Няма друго подходящо ястие в колекцията.');
};
const weekendText = () => (weekend ? dateRange(new Date(`${weekend.from}T12:00:00`), new Date(`${weekend.to}T12:00:00`)) : 'уикенда');
const discountTag = offer => (offer.discount ? `<em class="discount">−${offer.discount}%</em>` : '');
function newMenu(cooks) {
  const plan = makePlan(cooks);
  if (plan) setPlan(plan, 'Готово е ново меню. Старото е в „По-ранни менюта“.', { cooks });
  else toast('Добави поне една закуска и едно основно ястие.');
}
$('#generate').onclick = () => newMenu(weekCooks());
$('#cooks').onchange = event => { state.cooks = Number(event.target.value); save(); if (recipesReady) newMenu(state.cooks); };
$('#reuse').onchange = event => {
  const [kind, key] = event.target.value.split(':');
  const plan = kind === 'week' ? planOf(key) : state.saved[key]?.plan;
  if (plan) setPlan(structuredClone(plan), 'Менюто е повторено.');
};
$('#toShop').onclick = () => showTab('shop');

/* ---------- Shopping ---------- */
function shoppingItems(id = weekId()) {
  const plan = planOf(id);
  const week = weekOf(id);
  const built = plan && recipesReady ? L.buildShopping(plan, recipes, weekOffers(id)) : { items: [], missing: [] };
  const done = new Set(week.checked);
  const items = [...built.items, ...week.items.map(item => {
    const offer = item.offerUrl && offers?.find(entry => entry.url === item.offerUrl);
    return { ...item, manual: true, offer, cost: offer ? L.estimateCost(item.name, new Map(), offer) : null };
  })];
  return { missing: built.missing, items: items.map(item => ({ ...item, done: done.has(item.id) })) };
}
const euro = value => `${value.toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const costText = ({ cost }) => (!cost ? '' : `<small>${cost.packs > 1 ? `${cost.packs} × ${euro(cost.price)} = ${euro(cost.total)}` : cost.packs ? euro(cost.total) : `≈ ${euro(cost.total)}`}</small>`);
function renderBill(items) {
  const bill = L.estimateBill(items);
  $('#bill').hidden = !bill.priced;
  if (!bill.priced) return;
  const taken = items.some(item => item.done);
  const { unpriced } = bill;
  $('#bill').innerHTML = `<h2>Предполагаема сметка</h2><strong>≈ ${euro(bill.total)}</strong>${taken ? `<p>Остава да вземете за около ${euro(bill.left)}</p>` : ''}<p>${unpriced.length ? `Сметнати са ${bill.priced} продукта по цените в брошурата. На касата ще е повече, защото там няма цена за: ${escapeHtml(unpriced.join(', '))}.` : 'Всички продукти имат цена в брошурата.'} Подправките не се броят.</p>`;
}
const shopRow = item => `<div class="item${item.done ? ' done' : ''}"><label><input type="checkbox" data-id="${escapeHtml(item.id)}"${item.done ? ' checked' : ''}><span>${escapeHtml(item.name)}${item.dishes?.length ? ` <i>(${escapeHtml(item.dishes.join(', '))})</i>` : ''}${item.offer && !item.done ? `<small><mark>${escapeHtml(item.offer.price)}</mark>${discountTag(item.offer)} ${item.manual ? '' : escapeHtml(item.offer.name)}</small>` : ''}</span><b>${escapeHtml(item.quantity)}${item.done ? '' : costText(item)}</b></label>${item.manual ? `<button class="remove" data-id="${escapeHtml(item.id)}" aria-label="Махни ${escapeHtml(item.name)}">Махни</button>` : ''}</div>`;
function renderShopping() {
  const { items, missing } = shoppingItems();
  const left = items.filter(item => !item.done && item.category !== 'spices').length;
  $('#countBadge').textContent = left;
  $('#countBadge').hidden = !left;
  $('#shopSummary').textContent = items.length ? `Остават ${left} продукта, без подправките.` : '';
  renderBill(items);
  $('#shopMissing').hidden = !missing.length;
  $('#shopMissing').textContent = `Няма рецепта за: ${missing.join(', ')}. Продуктите им не са в списъка.`;
  const open = [...document.querySelectorAll('#shoppingList details[open]')].map(node => node.id);
  const fold = (id, title, group) => (group.length ? `<details class="fold" id="${id}"${open.includes(id) ? ' open' : ''}><summary>${title} (${group.length})</summary>${group.map(shopRow).join('')}</details>` : '');
  const waiting = items.filter(item => !item.done);
  const taken = items.filter(item => item.done);
  $('#clearChecks').hidden = !taken.length;
  $('#shoppingList').innerHTML = items.length ? `${left ? '' : '<p class="empty">Всичко е взето.</p>'}<div class="groups">${L.CATEGORIES.filter(({ id }) => id !== 'spices').map(({ id, label }) => {
    const group = waiting.filter(item => item.category === id);
    return group.length ? `<section><h2>${label}</h2>${group.map(shopRow).join('')}</section>` : '';
  }).join('')}</div>${fold('spices', 'Подправки: провери какво имаш', waiting.filter(item => item.category === 'spices'))}${fold('taken', 'Взети', taken)}` : recipesReady && weeksReady ? '<p class="empty">Направи меню и продуктите ще се появят тук.</p>' : skeleton(6, 'list-skeleton');
}
$('#shoppingList').onchange = event => change({ type: 'check', id: event.target.dataset.id, done: event.target.checked });
$('#shoppingList').onclick = event => {
  const button = event.target.closest('.remove');
  if (button) removeItem(button.dataset.id, weekId());
};
function removeItem(itemId, id) {
  const item = weekOf(id).items.find(entry => entry.id === itemId);
  if (!item) return;
  change({ type: 'remove', id: itemId }, id);
  toast(`${item.name} е махнат от списъка.`, 'Върни', () => change({ type: 'add', item }, id));
}
$('#addItemForm').onsubmit = event => {
  event.preventDefault();
  const name = $('#newItem').value.trim();
  if (!name) return;
  change({ type: 'add', item: { id: `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, name, quantity: $('#newQty').value.trim(), category: L.classify(name), offerUrl: '' } });
  event.target.reset();
  $('#newItem').focus();
};
$('#clearChecks').onclick = () => {
  const id = weekId();
  const { checked } = weekOf(id);
  change({ type: 'uncheck' });
  toast('Отметките са изчистени.', 'Върни', () => change(checked.map(item => ({ type: 'check', id: item, done: true })), id));
};
$('#copyList').onclick = async () => {
  const { items } = shoppingItems();
  if (!items.length) return;
  const text = L.CATEGORIES.map(({ id, label }) => {
    const group = items.filter(item => item.category === id && !item.done);
    return group.length ? `${label}\n${group.map(item => `☐ ${item.name}${item.quantity ? `: ${item.quantity}` : ''}${item.dishes?.length ? ` (${item.dishes.join(', ')})` : ''}`).join('\n')}` : '';
  }).filter(Boolean).join('\n\n');
  try { await navigator.clipboard.writeText(text); toast('Списъкът е копиран.'); } catch { toast('Браузърът не разреши копиране.'); }
};

/* ---------- Recipes ---------- */
function renderRecipes() {
  const root = $('#recipeCards');
  if (!recipesReady) { root.innerHTML = skeleton(4, 'recipe-cards'); return; }
  const plan = currentPlan();
  const runs = plan ? [...L.breakfastRuns(plan), ...L.mainRuns(plan)] : [];
  const [scope, category, tag] = ['#filterScope', '#filterCategory', '#filterTag'].map(id => $(id).value);
  const rows = recipes.filter(recipe => (scope === 'all' || runs.some(run => run.name === recipe.name)) && (!category || recipe.category === category) && (!tag || recipe.tags?.includes(tag)));
  root.innerHTML = rows.length ? rows.map(recipe => {
    const run = scope === 'week' && runs.find(item => item.name === recipe.name);
    const servings = recipe.servings || L.PEOPLE;
    const portions = run ? run.portions : servings;
    return `<details class="recipe-card" data-name="${escapeHtml(recipe.name)}"${openRecipes.has(recipe.name) ? ' open' : ''}><summary><strong>${escapeHtml(recipe.name)}</strong><span>${portions} порции · ${escapeHtml([mealLabels[recipe.category], ...(recipe.tags || []).map(item => tagLabels[item] || item)].join(', '))}</span></summary>
      <ul>${(recipe.ingredients || []).map(item => `<li>${escapeHtml(item.name)}<b>${escapeHtml(L.scaleQuantity(item.quantity, portions / servings))}</b></li>`).join('')}</ul>
      <ol>${(recipe.instructions || []).map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
      ${/^https?:\/\//i.test(recipe.source || '') ? `<a href="${escapeHtml(recipe.source)}" target="_blank" rel="noopener noreferrer">Източник</a>` : ''}<button class="delete" data-id="${escapeHtml(recipe._id)}">Изтрий рецептата</button></details>`;
  }).join('') : '<p class="empty">Няма рецепти за този избор.</p>';
}
$('#recipeCards').addEventListener('toggle', event => { const { name } = event.target.dataset; if (event.target.open) openRecipes.add(name); else openRecipes.delete(name); }, true);
$('#recipeCards').onclick = event => {
  const button = event.target.closest('.delete');
  if (!button) return;
  if (!button.dataset.sure) { button.dataset.sure = '1'; button.textContent = 'Натисни пак, за да я изтриеш завинаги'; return; }
  withBusy(button, 'Изтривам…', async () => {
    try {
      await api(`/api/recipes/${button.dataset.id}`, { method: 'DELETE' });
      storeRecipes(recipes.filter(recipe => recipe._id !== button.dataset.id));
      renderAll();
      toast('Рецептата е изтрита.');
    } catch (error) { toast(error.message); }
  });
};
for (const id of ['#filterScope', '#filterCategory', '#filterTag']) $(id).onchange = renderRecipes;

function storeRecipes(next) {
  recipes = next;
  recipesReady = true;
  try { localStorage.setItem(RECIPES_KEY, JSON.stringify(recipes)); } catch { /* The copy only speeds up the next start. */ }
}
// The first version kept everything on the phone: old menus stay in the reuse list, own products move to the shared list.
function migrateOldState() {
  if (state.migrated) return;
  const old = readStored(OLD_KEY, {});
  const known = new Set(recipes.flatMap(recipe => (recipe.ingredients || []).map(item => item.name.toLocaleLowerCase('bg'))));
  const listed = (Array.isArray(old.list) ? old.list : []).flatMap(group => (Array.isArray(group?.[1]) ? group[1] : [])).filter(([name]) => name && !known.has(String(name).toLocaleLowerCase('bg'))).map(([name, quantity]) => ({ name, quantity }));
  const ops = [...(Array.isArray(old.manual) ? old.manual : []), ...listed].filter(item => item?.name && !item.done).map(item => ({ type: 'add', item: { id: `old:${String(item.name).slice(0, 140)}`, name: String(item.name), quantity: String(item.quantity || ''), category: item.category || L.classify(String(item.name)), offerUrl: '' } }));
  state.saved = (Array.isArray(old.menuHistory) ? old.menuHistory : []).filter(entry => entry?.name && L.isFullWeek(entry.plan)).map(({ name, plan }) => ({ name, plan })).reverse();
  if (L.isFullWeek(old.plan)) state.saved.unshift({ name: 'Последното незаписано меню', plan: old.plan });
  if ([3, 4, 5].includes(old.cooks)) state.cooks = old.cooks;
  state.migrated = true;
  save();
  if (ops.length) change(ops, monday(1));
}
async function loadRecipes() {
  storeRecipes(await api('/api/recipes'));
  recipesLoaded = true;
  migrateOldState();
  renderAll();
  renderAiNeed();
  ensureMenu();
}
const afterAdding = recipe => { storeRecipes([...recipes, recipe]); $('#filterScope').value = 'all'; openRecipes.add(recipe.name); renderAll(); };
$('#recipeImportForm').onsubmit = event => {
  event.preventDefault();
  const message = $('#recipeImportMessage');
  message.textContent = '';
  withBusy($('#recipeImportButton'), 'Чета страницата…', async () => {
    try {
      const recipe = await api('/api/recipes/import', { method: 'POST', body: JSON.stringify({ url: $('#recipeImportUrl').value.trim(), category: $('#recipeImportCategory').value }) });
      afterAdding(recipe);
      event.target.reset();
      message.textContent = `„${recipe.name}“ е добавена. Провери продуктите и порциите (${recipe.servings}).`;
    } catch (error) { message.textContent = error.message; }
  });
};
const lines = id => $(id).value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
$('#recipeForm').onsubmit = event => {
  event.preventDefault();
  const message = $('#recipeMessage');
  message.textContent = '';
  const body = {
    name: $('#recipeName').value.trim(), category: $('#recipeCategory').value, servings: Number($('#recipeServings').value),
    tags: [...document.querySelectorAll('#recipeTag input:checked')].map(input => input.value),
    ingredients: lines('#recipeIngredients').map(line => { const [name, ...rest] = line.split(/\s+[—–-]\s+/); return { name, quantity: rest.join(' - ') }; }),
    instructions: lines('#recipeInstructions'), source: ''
  };
  withBusy($('#recipeButton'), 'Запазвам…', async () => {
    try {
      const recipe = await api('/api/recipes', { method: 'POST', body: JSON.stringify(body) });
      afterAdding(recipe);
      event.target.reset();
      message.textContent = `„${recipe.name}“ е добавена.`;
    } catch (error) { message.textContent = error.message; }
  });
};

/* ---------- AI recipe search ---------- */
let aiTimer;
let aiFound = [];
let aiInfo = null;
// Brochure products with fewer than two dishes in our collection.
const aiGaps = () => (recipesReady && offers?.length ? L.coverage(recipes, offers).filter(row => row.dishes < 2) : null);
function renderAiNeed() {
  const gaps = aiGaps();
  $('#aiNeed').textContent = !gaps ? 'Сравнявам рецептите с брошурата…' : gaps.length ? `Малко рецепти имате за: ${gaps.map(row => row.name.toLocaleLowerCase('bg')).join(', ')}.` : `${recipes.length} рецепти покриват основните продукти в брошурата. AI не е нужен сега.`;
  $('#aiSearch').hidden = !gaps?.length && aiInfo?.status !== 'running';
}
async function checkAi() {
  clearTimeout(aiTimer);
  if (!token) return;
  const button = $('#aiSearch');
  try {
    const result = await api('/api/ai');
    aiInfo = result;
    renderAiNeed();
    const running = result.status === 'running';
    button.disabled = running || !result.enabled;
    button.classList.toggle('busy', running);
    button.textContent = running ? 'Търся…' : 'Потърси с AI';
    if (!result.enabled) $('#aiMessage').textContent = 'AI още не е включен: в Render липсва ключ.';
    else if (running) $('#aiMessage').textContent = 'Търся рецепти в интернет. Отнема няколко минути, можеш да разглеждаш останалото.';
    else if (result.status === 'error') $('#aiMessage').textContent = result.error;
    else $('#aiMessage').textContent = `${result.status !== 'done' ? '' : result.recipes.length ? `Запазени нови рецепти: ${result.recipes.length}. ` : 'Не намерих подходящи нови рецепти. '}Изразходвани ${result.spentUsd.toLocaleString('bg-BG')} от ${result.budgetUsd} долара.`;
    if (result.products) $('#aiMessage').textContent += ` В базата има копие на ${result.products} продукта от брошури.`;
    aiFound = result.status === 'done' ? result.recipes : [];
    renderAi();
    // The server has already saved them; bring them into the menu suggestions.
    if (aiFound.some(found => !recipes.some(recipe => recipe.name === found.name))) await loadRecipes();
    if (running) aiTimer = setTimeout(checkAi, 6000);
  } catch (error) { if (error.status !== 401) $('#aiMessage').textContent = error.message; }
}
function renderAi() {
  $('#aiResults').innerHTML = aiFound.map(recipe => `<details class="recipe-card"><summary><strong>${escapeHtml(recipe.name)}</strong><span>${recipe.servings} порции${recipe.offers.length ? `. От брошурата: ${escapeHtml(recipe.offers.join('; '))}` : ''}</span></summary><ul>${recipe.ingredients.map(item => `<li>${escapeHtml(item.name)}<b>${escapeHtml(item.quantity)}</b></li>`).join('')}</ul><ol>${recipe.instructions.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol><p><a href="${escapeHtml(recipe.source)}" target="_blank" rel="noopener noreferrer">Виж оригиналната рецепта</a></p></details>`).join('');
}
$('#aiSearch').onclick = async () => {
  $('#aiSearch').disabled = true;
  try { await api('/api/ai', { method: 'POST', body: JSON.stringify({ focus: (aiGaps() || []).map(row => `${row.name}: ${row.offer.name}`.slice(0, 60)) }) }); await checkAi(); }
  catch (error) { $('#aiMessage').textContent = error.message; $('#aiSearch').disabled = false; }
};
/* ---------- Offers ---------- */
$('#offerCategoryFilter').innerHTML = '<option value="">Всички категории</option>' + Object.entries(offerLabels).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
function renderOffers() {
  if (!offers) return;
  const added = new Set(weekOf(monday(1)).items.map(item => item.offerUrl));
  const needed = new Map(shoppingItems(monday(1)).items.filter(item => !item.manual && item.offer).map(item => [item.offer.url, item]));
  const query = $('#offerSearch').value.trim().toLocaleLowerCase('bg');
  const category = $('#offerCategoryFilter').value;
  const shown = offers.filter(offer => (!category || offer.category === category) && (!query || `${offer.name} ${offer.topic || ''}`.toLocaleLowerCase('bg').includes(query)));
  $('#offerStatus').textContent = `Показани ${shown.length} от ${offers.length} оферти.`;
  $('#offerList').innerHTML = shown.length ? Object.entries(offerLabels).map(([id, label]) => {
    const group = shown.filter(offer => offer.category === id);
    return group.length ? `<h2>${label}</h2><div class="offers">${group.map(offer => `<article class="offer${added.has(offer.url) ? ' added' : ''}"><img src="${escapeHtml(offer.image)}" alt="" loading="lazy" width="84" height="84"><div><strong>${escapeHtml(offer.name)}</strong><p class="price"><mark>${offer.previousPrice ? `<del>${escapeHtml(offer.previousPrice)}</del>` : ''}${escapeHtml(offer.price || 'Виж цената')}</mark>${discountTag(offer)}</p><p>${escapeHtml(offer.measure || '')}</p><p>${escapeHtml(offer.validity || '')} <a href="${escapeHtml(offer.url)}" target="_blank" rel="noopener">Виж</a></p>${needed.has(offer.url) ? `<p class="needed">Вече е в менюто: ${escapeHtml(needed.get(offer.url).name)} ${escapeHtml(needed.get(offer.url).quantity)}</p>` : ''}</div><button class="${added.has(offer.url) ? 'primary' : 'secondary'}" data-index="${offers.indexOf(offer)}" aria-pressed="${added.has(offer.url)}">${added.has(offer.url) ? '✓ Добавено' : 'Добави в списъка'}</button></article>`).join('')}</div>` : '';
  }).join('') : '<p class="empty">Няма такива оферти.</p>';
}
$('#offerList').onclick = event => {
  const offer = offers?.[Number(event.target.closest('button')?.dataset.index)];
  if (!offer) return;
  const id = monday(1);
  const existing = weekOf(id).items.find(item => item.offerUrl === offer.url);
  if (existing) return removeItem(existing.id, id);
  const category = { drinks: 'other', household: 'other' }[offer.category] || offer.category;
  change({ type: 'add', item: { id: `o:${offer.url.slice(-140)}`, name: offer.name, quantity: offer.measure || '', category, offerUrl: offer.url } }, id);
  toast(`${offer.name} е в списъка.`, 'Към списъка', () => { selected = 'next'; renderAll(); showTab('shop'); });
};
let offersLoading = false;
let offersPromise;
function loadOffers(refresh = false) {
  offersPromise ||= fetchOffers(refresh).finally(() => { offersPromise = undefined; });
  return offersPromise;
}
async function fetchOffers(refresh) {
  offersLoading = true;
  $('#offerDates').textContent = 'Зареждам офертите…';
  $('#offerStatus').textContent = '';
  $('#offerList').innerHTML = skeleton(6, 'offers');
  renderMenu();
  await withBusy($('#loadOffers'), 'Зареждам…', async () => {
    try {
      const result = await api(`/api/offers${refresh ? '?refresh=1' : ''}`);
      offers = result.offers || [];
      weekend = result.weekend;
      $('#offerDates').textContent = `Валидни за ${weekendText()}. Добавеното отива в списъка за ${weekDates(monday(1))}.${result.fromCopy ? ' Сайтът с офертите не отговаря, затова показвам копието от вашата база.' : ''}`;
      renderOffers();
    } catch (error) {
      $('#offerDates').textContent = error.message;
      if (offers) renderOffers(); else $('#offerList').innerHTML = '<p class="empty">Натисни „Обнови“, за да опиташ пак.</p>';
    }
  });
  offersLoading = false;
  renderAll();
  renderAiNeed();
  ensureMenu();
}
$('#offerSearch').oninput = renderOffers;
$('#offerCategoryFilter').onchange = renderOffers;
$('#loadOffers').onclick = () => loadOffers(true);

/* ---------- Session and navigation ---------- */
function renderAll() { renderMenu(); renderShopping(); renderRecipes(); renderOffers(); }
function showTab(id) {
  document.querySelectorAll('.panel').forEach(panel => panel.classList.toggle('active', panel.id === id));
  document.querySelectorAll('.tab').forEach(tab => { const on = tab.dataset.tab === id; tab.classList.toggle('active', on); if (on) tab.setAttribute('aria-current', 'page'); else tab.removeAttribute('aria-current'); });
  scrollTo(0, 0);
  if (id === 'recipes') renderRecipes();
  if (id === 'lidl' && !offers) loadOffers();
  if (id === 'recipes') checkAi();
}
document.querySelectorAll('.tab').forEach(tab => { tab.onclick = () => showTab(tab.dataset.tab); });
function showApp(on) { $('#loginGate').hidden = on; $('#appShell').hidden = !on; }
function endSession(message = '') {
  token = '';
  localStorage.removeItem(TOKEN_KEY);
  showApp(false);
  $('#loginError').textContent = message;
}
$('#appLogout').onclick = () => endSession();
$('#recipeLogin').onsubmit = event => {
  event.preventDefault();
  const message = $('#loginError');
  message.textContent = '';
  const slow = setTimeout(() => { message.textContent = 'Сървърът се събужда. Първото влизане може да отнеме около минута.'; }, 4000);
  withBusy($('#loginButton'), 'Влизам…', async () => {
    try {
      const result = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: $('#loginUsername').value, password: $('#loginPassword').value }) });
      token = result.token;
      localStorage.setItem(TOKEN_KEY, token);
      $('#loginPassword').value = '';
      message.textContent = '';
      start();
    } catch (error) { message.textContent = error.message; } finally { clearTimeout(slow); }
  });
};
function start() {
  showApp(true);
  if (!offers) loadOffers();
  renderAll();
  sync(true);
  loadRecipes().catch(error => {
    if (error.status === 401) return;
    if (!recipesReady) $('#weekSummary').textContent = error.message;
    toast(error.message, 'Опитай пак', start);
  });
}
selected = Object.keys(state.weeks).length ? defaultWeek() : '';
if (token) start(); else showApp(false);
