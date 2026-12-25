const L = window.OurWeek;
const $ = selector => document.querySelector(selector);
const STATE_KEY = 'our-week-v2';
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
const state = readStored(STATE_KEY, {});
state.manual = Array.isArray(state.manual) ? state.manual : [];
state.menuHistory = (Array.isArray(state.menuHistory) ? state.menuHistory : []).filter(entry => entry?.name && L.isFullWeek(entry.plan));
state.checks ||= {};
state.cooks = [3, 4, 5].includes(state.cooks) ? state.cooks : 4;
let recipes = readStored(RECIPES_KEY, []);
let recipesReady = recipes.length > 0;
let offers = null;
let weekend = null;
let token = sessionStorage.getItem(TOKEN_KEY) || '';
const openRecipes = new Set();
const save = () => localStorage.setItem(STATE_KEY, JSON.stringify(state));

const activeMenu = () => state.menuHistory.find(entry => entry.id === state.activeMenuId);
const currentPlan = () => activeMenu()?.plan || (L.isFullWeek(state.plan) ? state.plan : null);
const checksKey = () => activeMenu()?.id || 'draft';
const checks = () => (state.checks[checksKey()] ||= {});

/* ---------- Loading ---------- */
let pending = 0;
function track(change) { pending += change; $('#progress').hidden = pending === 0; }
async function withBusy(button, label, work) {
  const text = button.textContent;
  button.disabled = true;
  button.classList.add('busy');
  button.textContent = label;
  try { return await work(); } finally { button.disabled = false; button.classList.remove('busy'); button.textContent = text; }
}
const skeleton = (count, className) => `<div class="${className}" aria-busy="true">${'<div class="skeleton"></div>'.repeat(count)}</div>`;

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) };
  track(1);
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
  } finally { track(-1); }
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
const dayName = slot => L.DAYS[Math.floor(slot / 2)].toLocaleLowerCase('bg');
const meal = slot => (slot % 2 ? 'вечеря' : 'обяд');
function setPlan(plan) {
  state.plan = plan;
  state.activeMenuId = '';
  state.checks.draft = {};
  save();
  renderAll();
}
function replacePlan(plan, message, cooks = state.cooks) {
  const before = { plan: state.plan, activeMenuId: state.activeMenuId, draft: state.checks.draft };
  setPlan(plan);
  toast(message, 'Върни', () => {
    Object.assign(state, { plan: before.plan, activeMenuId: before.activeMenuId, cooks });
    state.checks.draft = before.draft || {};
    save();
    renderAll();
  });
}
const swapButton = (kind, run) => `<button class="swap" data-kind="${kind}" data-start="${run.start}" aria-label="Смени ${escapeHtml(run.name)}">Смени</button>`;
function renderMenu() {
  const plan = currentPlan();
  const entry = activeMenu();
  $('#weekTitle').textContent = entry?.name || 'Меню за седмицата';
  $('#makeList').textContent = entry ? 'Към списъка за пазар' : 'Направи кошница и запази';
  $('#makeList').disabled = !plan;
  $('#generate').disabled = !recipesReady;
  $('#cooks').value = state.cooks;
  $('#menuArchive').innerHTML = `<option value="">${entry ? 'Текущо меню' : 'Избери меню'}</option>` + [...state.menuHistory].reverse().map(item => `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join('');
  $('#menuArchive').value = entry?.id || '';
  if (!plan) {
    $('#weekSummary').textContent = recipesReady ? 'Добави поне една закуска и едно основно ястие в „Рецепти“.' : 'Зареждам рецептите…';
    $('#weekOffers').textContent = '';
    $('#week').innerHTML = recipesReady ? '' : skeleton(4, 'week-skeleton');
    return;
  }
  const mains = L.mainRuns(plan);
  const promoted = offers ? L.buildShopping(plan, recipes, offers).items.filter(item => item.offer).length : 0;
  $('#weekOffers').textContent = offers ? `${promoted} продукта са в брошурата за ${weekendText()}.` : offersLoading ? 'Гледам промоциите в Lidl…' : 'Офертите не са заредени.';
  const free = L.DAYS.filter((_, day) => !mains.some(run => Math.floor(run.start / 2) === day)).map(day => day.toLocaleLowerCase('bg'));
  $('#weekSummary').textContent = `Готвите ${mains.length} пъти.${free.length ? ` Без готвене: ${free.join(', ')}.` : ''}`;
  $('#week').innerHTML = `
    <div class="days">${L.DAYS.map((day, index) => `<span style="--s:${index * 2 + 1}">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'][index]}<i>${day}</i></span>`).join('')}</div>
    <div class="mains">${mains.map(run => {
    const end = run.start + run.length - 1;
    return `<article style="--s:${run.start + 1};--n:${run.length}"><button class="dish" data-name="${escapeHtml(run.name)}">${escapeHtml(run.name)}</button><p>Сготви ${dayName(run.start).startsWith('в') ? 'във' : 'в'} ${dayName(run.start)} за ${meal(run.start)}, ${run.portions} порции</p>${run.length > 1 ? `<p>Стига до ${dayName(end)}, ${meal(end)}</p>` : ''}${swapButton('main', run)}</article>`;
  }).join('')}</div>
    <h2>Закуски</h2>
    <div class="breakfasts">${L.breakfastRuns(plan).map(run => `<article style="--s:${run.start * 2 + 1};--n:${run.length * 2}"><button class="dish" data-name="${escapeHtml(run.name)}">${escapeHtml(run.name)}</button><p>${L.DAYS[run.start]}${run.length > 1 ? ` – ${L.DAYS[run.start + run.length - 1].toLocaleLowerCase('bg')}` : ''}</p>${swapButton('breakfast', run)}</article>`).join('')}</div>`;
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
  const plan = L.swapDish(currentPlan(), swap.dataset.kind, Number(swap.dataset.start), recipes, { offers });
  if (plan) replacePlan(plan, 'Ястието е сменено.');
  else toast('Няма друго подходящо ястие в колекцията.');
};
const weekendText = () => {
  if (!weekend) return 'уикенда';
  const [from, to] = [weekend.from, weekend.to].map(date => new Date(`${date}T12:00:00`));
  const format = date => date.toLocaleDateString('bg-BG', { day: 'numeric', month: 'long' });
  return format(from) === format(to) ? format(from) : from.getMonth() === to.getMonth() ? `${from.getDate()}–${format(to)}` : `${format(from)} – ${format(to)}`;
};
const discountTag = offer => (offer.discount ? `<em class="discount">−${offer.discount}%</em>` : '');
let variants = [];
async function openVariants() {
  $('#variantDialog').showModal();
  if (!offers) {
    $('#variantInfo').textContent = 'Гледам промоциите в брошурата…';
    $('#variants').innerHTML = skeleton(3, 'variants');
    $('#variantMore').hidden = true;
    await loadOffers();
    if (!$('#variantDialog').open) return;
  }
  renderVariants();
}
function renderVariants() {
  variants = L.createVariants(recipes, { cooks: state.cooks, previous: currentPlan(), offers });
  $('#variantMore').hidden = !variants.length;
  $('#variantInfo').textContent = !variants.length ? 'Добави поне една закуска и едно основно ястие.' : offers ? `По промоциите в Lidl за ${weekendText()}. Готвене: ${state.cooks} пъти.` : 'Офертите не се заредиха, затова менютата не са съобразени с тях.';
  $('#variants').innerHTML = variants.map(({ title, plan }, index) => {
    const deals = L.buildShopping(plan, recipes, offers).items.filter(item => item.offer).sort((a, b) => (b.offer.discount || 0) - (a.offer.discount || 0));
    return `<article><h3>${title}</h3><ul>${L.mainRuns(plan).map(run => `<li><strong>${escapeHtml(run.name)}</strong><span>${L.DAYS[Math.floor(run.start / 2)]}, ${run.portions} порции</span></li>`).join('')}</ul><p>Закуски: ${escapeHtml(L.breakfastRuns(plan).map(run => run.name.toLocaleLowerCase('bg')).join(', '))}</p>${deals.length ? `<div class="deals"><b>${deals.length} продукта в брошурата</b>${deals.slice(0, 5).map(item => `<span>${escapeHtml(item.name)} ${discountTag(item.offer)}</span>`).join('')}</div>` : ''}<button class="primary" data-index="${index}">Избери</button></article>`;
  }).join('');
}
$('#variants').onclick = event => {
  const variant = variants[event.target.closest('button')?.dataset.index];
  if (!variant) return;
  $('#variantDialog').close();
  if (currentPlan()) replacePlan(variant.plan, 'Менюто е избрано.');
  else setPlan(variant.plan);
};
$('#variantMore').onclick = () => { renderVariants(); $('#variantDialog').scrollTo(0, 0); };
$('#variantClose').onclick = () => $('#variantDialog').close();

function newMenu(previousCooks) {
  const plan = L.createMenu(recipes, { cooks: state.cooks, previous: currentPlan(), offers });
  if (!plan) return toast('Добави поне една закуска и едно основно ястие.');
  if (currentPlan()) replacePlan(plan, 'Готово е ново меню.', previousCooks);
  else setPlan(plan);
}
$('#generate').onclick = () => openVariants();
$('#cooks').onchange = event => { const previousCooks = state.cooks; state.cooks = Number(event.target.value); save(); if (recipesReady) newMenu(previousCooks); };
$('#menuArchive').onchange = event => { state.activeMenuId = event.target.value; save(); renderAll(); };
$('#makeList').onclick = () => {
  if (activeMenu()) return showTab('shop');
  $('#menuName').value = `Седмица от ${new Date().toLocaleDateString('bg-BG', { day: 'numeric', month: 'long' })}`;
  $('#saveMessage').textContent = '';
  $('#saveDialog').showModal();
  $('#menuName').select();
};
$('#saveCancel').onclick = () => $('#saveDialog').close();
$('#saveForm').onsubmit = event => {
  event.preventDefault();
  const name = $('#menuName').value.trim();
  if (name.length < 2) { $('#saveMessage').textContent = 'Името трябва да е поне 2 символа.'; return; }
  if (state.menuHistory.some(entry => entry.name.toLocaleLowerCase('bg') === name.toLocaleLowerCase('bg'))) { $('#saveMessage').textContent = 'Вече има меню с това име.'; return; }
  const entry = { id: `menu-${Date.now()}`, name, createdAt: new Date().toISOString(), plan: structuredClone(currentPlan()) };
  state.checks[entry.id] = { ...state.checks.draft };
  state.menuHistory = [...state.menuHistory, entry].slice(-30);
  state.activeMenuId = entry.id;
  const kept = new Set(['draft', ...state.menuHistory.map(item => item.id)]);
  for (const key of Object.keys(state.checks)) if (!kept.has(key)) delete state.checks[key];
  save();
  $('#saveDialog').close();
  renderAll();
  showTab('shop');
};

/* ---------- Shopping ---------- */
function shoppingItems() {
  const plan = currentPlan();
  const built = plan && recipesReady ? L.buildShopping(plan, recipes, offers) : { items: [], missing: [] };
  const done = checks();
  return {
    missing: built.missing,
    items: [...built.items.map(item => ({ ...item, done: !!done[item.id] })), ...state.manual.map((item, index) => ({ ...item, id: `manual-${index}`, manual: index }))]
  };
}
function renderShopping() {
  const { items, missing } = shoppingItems();
  const left = items.filter(item => !item.done && item.category !== 'spices').length;
  $('#countBadge').textContent = left;
  $('#countBadge').hidden = !left;
  $('#shopSummary').textContent = items.length ? `Остават ${left} продукта, без подправките.` : '';
  $('#shopMissing').hidden = !missing.length;
  $('#shopMissing').textContent = `Няма рецепта за: ${missing.join(', ')}. Продуктите им не са в списъка.`;
  const spicesOpen = $('.spices')?.open;
  $('#shoppingList').innerHTML = items.length ? L.CATEGORIES.map(({ id, label }) => {
    const group = items.filter(item => item.category === id);
    if (!group.length) return '';
    const rows = group.map(item => `<div class="item${item.done ? ' done' : ''}"><label><input type="checkbox" data-id="${escapeHtml(item.id)}"${item.done ? ' checked' : ''}><span>${escapeHtml(item.name)}${item.offer ? `<small><mark>${escapeHtml(item.offer.price)}</mark>${discountTag(item.offer)} ${escapeHtml(item.offer.name)}</small>` : ''}</span><b>${escapeHtml(item.quantity)}</b></label>${item.manual === undefined ? '' : `<button class="remove" data-index="${item.manual}" aria-label="Махни ${escapeHtml(item.name)}">Махни</button>`}</div>`).join('');
    return id === 'spices' ? `<details class="spices"${spicesOpen ? ' open' : ''}><summary>${label}: провери какво имаш (${group.length})</summary>${rows}</details>` : `<section><h2>${label}</h2>${rows}</section>`;
  }).join('') : recipesReady ? '<p class="empty">Направи меню и продуктите ще се появят тук.</p>' : skeleton(6, 'list-skeleton');
}
$('#shoppingList').onchange = event => {
  const { id } = event.target.dataset;
  if (id.startsWith('manual-')) state.manual[Number(id.slice(7))].done = event.target.checked;
  else checks()[id] = event.target.checked;
  save();
  renderShopping();
};
$('#shoppingList').onclick = event => {
  const button = event.target.closest('.remove');
  if (!button) return;
  const index = Number(button.dataset.index);
  const [removed] = state.manual.splice(index, 1);
  save();
  renderShopping();
  toast(`${removed.name} е махнат от списъка.`, 'Върни', () => { state.manual.splice(index, 0, removed); save(); renderShopping(); });
};
function addManual(name, quantity, category = L.classify(name)) {
  state.manual.push({ name, quantity, category, done: false });
  save();
  renderShopping();
}
$('#addItemForm').onsubmit = event => {
  event.preventDefault();
  const name = $('#newItem').value.trim();
  if (!name) return;
  addManual(name, $('#newQty').value.trim());
  event.target.reset();
  $('#newItem').focus();
};
$('#clearChecks').onclick = () => { state.checks[checksKey()] = {}; state.manual.forEach(item => { item.done = false; }); save(); renderShopping(); };
$('#copyList').onclick = async () => {
  const { items } = shoppingItems();
  if (!items.length) return;
  const text = L.CATEGORIES.map(({ id, label }) => {
    const group = items.filter(item => item.category === id && !item.done);
    return group.length ? `${label}\n${group.map(item => `☐ ${item.name}${item.quantity ? `: ${item.quantity}` : ''}`).join('\n')}` : '';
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
      ${/^https?:\/\//i.test(recipe.source || '') ? `<a href="${escapeHtml(recipe.source)}" target="_blank" rel="noopener noreferrer">Източник</a>` : ''}</details>`;
  }).join('') : '<p class="empty">Няма рецепти за този избор.</p>';
}
$('#recipeCards').addEventListener('toggle', event => { const { name } = event.target.dataset; if (event.target.open) openRecipes.add(name); else openRecipes.delete(name); }, true);
for (const id of ['#filterScope', '#filterCategory', '#filterTag']) $(id).onchange = renderRecipes;

function storeRecipes(next) {
  recipes = next;
  recipesReady = true;
  try { localStorage.setItem(RECIPES_KEY, JSON.stringify(recipes)); } catch { /* The copy only speeds up the next start. */ }
}
// Older versions kept one mixed list; keep only what was added by hand or from offers.
function migrateOldList() {
  if (!Array.isArray(state.list)) return;
  const known = new Set(recipes.flatMap(recipe => (recipe.ingredients || []).map(item => item.name.toLocaleLowerCase('bg'))));
  for (const [name, quantity] of state.list.flatMap(group => (Array.isArray(group?.[1]) ? group[1] : []))) {
    if (name && !known.has(String(name).toLocaleLowerCase('bg'))) state.manual.push({ name: String(name), quantity: String(quantity || ''), category: L.classify(name), done: false });
  }
  delete state.list;
  delete state.checked;
  save();
}
async function loadRecipes() {
  storeRecipes(await api('/api/recipes'));
  migrateOldList();
  if (!currentPlan()) {
    const plan = L.createMenu(recipes, { cooks: state.cooks, offers });
    if (plan) { state.plan = plan; save(); }
  }
  renderAll();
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
async function checkAi() {
  clearTimeout(aiTimer);
  if (!token) return;
  const button = $('#aiSearch');
  try {
    const result = await api('/api/ai');
    const running = result.status === 'running';
    button.disabled = running || !result.enabled;
    button.classList.toggle('busy', running);
    button.textContent = running ? 'Търся…' : 'Потърси с AI';
    if (!result.enabled) $('#aiMessage').textContent = 'Още не е включено: в Render липсва AI ключ.';
    else if (running) $('#aiMessage').textContent = 'Търся рецепти в интернет. Отнема няколко минути, можеш да разглеждаш останалото.';
    else if (result.status === 'error') $('#aiMessage').textContent = result.error;
    else $('#aiMessage').textContent = `${result.status === 'done' && !result.recipes.length ? 'Не намерих подходящи нови рецепти. ' : ''}Изразходвани ${result.spentUsd.toLocaleString('bg-BG')} от ${result.budgetUsd} долара.`;
    aiFound = result.status === 'done' ? result.recipes : [];
    renderAi();
    if (running) aiTimer = setTimeout(checkAi, 6000);
  } catch (error) { if (error.status !== 401) $('#aiMessage').textContent = error.message; }
}
function renderAi() {
  const saved = new Set(recipes.map(recipe => recipe.name));
  $('#aiResults').innerHTML = aiFound.map((recipe, index) => `<details class="recipe-card"><summary><strong>${escapeHtml(recipe.name)}</strong><span>${recipe.servings} порции${recipe.offers.length ? `. От брошурата: ${escapeHtml(recipe.offers.join('; '))}` : ''}</span></summary><ul>${recipe.ingredients.map(item => `<li>${escapeHtml(item.name)}<b>${escapeHtml(item.quantity)}</b></li>`).join('')}</ul><ol>${recipe.instructions.map(step => `<li>${escapeHtml(step)}</li>`).join('')}</ol><p><a href="${escapeHtml(recipe.source)}" target="_blank" rel="noopener noreferrer">Виж оригиналната рецепта</a></p><button class="primary" data-index="${index}"${saved.has(recipe.name) ? ' disabled' : ''}>${saved.has(recipe.name) ? 'Добавена' : 'Добави в колекцията'}</button></details>`).join('');
}
$('#aiSearch').onclick = async () => {
  $('#aiSearch').disabled = true;
  try { await api('/api/ai', { method: 'POST' }); await checkAi(); }
  catch (error) { $('#aiMessage').textContent = error.message; $('#aiSearch').disabled = false; }
};
$('#aiResults').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { offers: _offers, ...recipe } = aiFound[button.dataset.index];
  withBusy(button, 'Запазвам…', async () => {
    try { afterAdding(await api('/api/recipes', { method: 'POST', body: JSON.stringify(recipe) })); toast(`„${recipe.name}“ вече може да влезе в менюто.`); }
    catch (error) { toast(error.message); }
  }).then(renderAi);
};

/* ---------- Offers ---------- */
$('#offerCategoryFilter').innerHTML = '<option value="">Всички категории</option>' + Object.entries(offerLabels).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
function renderOffers() {
  if (!offers) return;
  const query = $('#offerSearch').value.trim().toLocaleLowerCase('bg');
  const category = $('#offerCategoryFilter').value;
  const shown = offers.filter(offer => (!category || offer.category === category) && (!query || `${offer.name} ${offer.topic || ''}`.toLocaleLowerCase('bg').includes(query)));
  $('#offerStatus').textContent = `Показани ${shown.length} от ${offers.length} оферти.`;
  $('#offerList').innerHTML = shown.length ? Object.entries(offerLabels).map(([id, label]) => {
    const group = shown.filter(offer => offer.category === id);
    return group.length ? `<h2>${label}</h2><div class="offers">${group.map(offer => `<article class="offer"><img src="${escapeHtml(offer.image)}" alt="" loading="lazy" width="84" height="84"><div><strong>${escapeHtml(offer.name)}</strong><p class="price"><mark>${offer.previousPrice ? `<del>${escapeHtml(offer.previousPrice)}</del>` : ''}${escapeHtml(offer.price || 'Виж цената')}</mark>${discountTag(offer)}</p><p>${escapeHtml(offer.measure || '')}</p><p>${escapeHtml(offer.validity || '')} <a href="${escapeHtml(offer.url)}" target="_blank" rel="noopener">Виж</a></p></div><button class="secondary" data-index="${offers.indexOf(offer)}">Добави в списъка</button></article>`).join('')}</div>` : '';
  }).join('') : '<p class="empty">Няма такива оферти.</p>';
}
$('#offerList').onclick = event => {
  const offer = offers?.[Number(event.target.closest('button')?.dataset.index)];
  if (!offer) return;
  const category = { drinks: 'other', household: 'other' }[offer.category] || offer.category;
  addManual(offer.name, offer.measure || '', category);
  toast(`${offer.name} е в списъка.`);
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
  await withBusy($('#loadOffers'), 'Зареждам…', async () => {
    try {
      const result = await api(`/api/offers${refresh ? '?refresh=1' : ''}`);
      offers = result.offers || [];
      weekend = result.weekend;
      $('#offerDates').textContent = `Валидни за ${weekendText()}.`;
      renderOffers();
    } catch (error) {
      $('#offerDates').textContent = error.message;
      if (offers) renderOffers(); else $('#offerList').innerHTML = '<p class="empty">Натисни „Обнови“, за да опиташ пак.</p>';
    }
  });
  offersLoading = false;
  renderMenu();
  renderShopping();
}
$('#offerSearch').oninput = renderOffers;
$('#offerCategoryFilter').onchange = renderOffers;
$('#loadOffers').onclick = () => loadOffers(true);

/* ---------- Session and navigation ---------- */
function renderAll() { renderMenu(); renderShopping(); renderRecipes(); }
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
  sessionStorage.removeItem(TOKEN_KEY);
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
      sessionStorage.setItem(TOKEN_KEY, token);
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
  loadRecipes().catch(error => {
    if (error.status === 401) return;
    if (!recipesReady) $('#weekSummary').textContent = error.message;
    toast(error.message, 'Опитай пак', start);
  });
}
if (token) start(); else showApp(false);
