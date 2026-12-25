import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../logic.js';

const L = globalThis.OurWeek;
const read = name => JSON.parse(fs.readFileSync(new URL(`../api/data/${name}`, import.meta.url)));
const details = new Map(read('recipe-details.json').map(recipe => [recipe.name, recipe]));
const recipes = read('seed-recipes.json').map(recipe => ({ ...recipe, ingredients: details.get(recipe.name)?.ingredients.map(([name, quantity]) => ({ name, quantity })) || recipe.ingredients }));
const quantity = (list, name) => list.items.find(item => item.name === name)?.quantity;
const week = (breakfast, main) => L.DAYS.map(day => ({ day, items: [['Закуска', breakfast], ['Обяд', main], ['Вечеря', main]] }));

test('cooks the chosen number of times and only repeats dishes consecutively', () => {
  for (const cooks of [3, 4, 5]) for (let i = 0; i < 40; i += 1) {
    const plan = L.createMenu(recipes, { cooks });
    assert.ok(L.isFullWeek(plan));
    const runs = L.mainRuns(plan);
    assert.equal(runs.length, cooks);
    assert.equal(new Set(runs.map(run => run.name)).size, cooks);
    assert.ok(runs.every(run => run.length >= 2 && run.length <= 5));
    assert.equal(new Set(runs.map(run => Math.floor(run.start / 2))).size, cooks, 'at most one cooking session a day');
  }
});
test('never serves cake as a main dish and keeps neighbouring dishes different', () => {
  for (let i = 0; i < 60; i += 1) {
    const runs = L.mainRuns(L.createMenu(recipes));
    assert.ok(!runs.some(run => /торта/.test(run.name)));
    const groups = runs.map(run => L.dishGroup(recipes.find(recipe => recipe.name === run.name)));
    groups.slice(1).forEach((group, index) => assert.notEqual(group, groups[index]));
  }
});
test('works with a tiny collection', () => {
  assert.equal(L.createMenu([]), null);
  assert.ok(L.isFullWeek(L.createMenu([{ name: 'А', category: 'breakfast' }, { name: 'Б', category: 'lunch' }])));
});
test('swapping changes one dish only', () => {
  const plan = L.createMenu(recipes);
  const before = L.mainRuns(plan);
  const after = L.mainRuns(L.swapDish(plan, 'main', before[1].start, recipes));
  assert.notEqual(after[1].name, before[1].name);
  assert.deepEqual([after[0], ...after.slice(2)], [before[0], ...before.slice(2)]);
});
test('totals follow portions, not the number of times a recipe appears', () => {
  const list = L.buildShopping(week('З', 'О'), [
    { name: 'З', category: 'breakfast', servings: 2, ingredients: [{ name: 'Яйце', quantity: '1 бр.' }, { name: 'Прясно мляко', quantity: '200 мл' }] },
    { name: 'О', category: 'lunch', servings: 4, ingredients: [{ name: 'Смесена кайма', quantity: '500 г' }, { name: 'Кайма', quantity: '0,1 кг' }, { name: 'Морков', quantity: '1 бр.' }, { name: 'Вода', quantity: '1 л' }] }
  ]);
  assert.equal(quantity(list, 'Яйца'), '7 бр.');
  assert.equal(quantity(list, 'Прясно мляко'), '1,4 л');
  assert.equal(quantity(list, 'Кайма'), '4,2 кг'); // 14 meals x 2 people / 4 portions = 7 batches
  assert.equal(quantity(list, 'Моркови'), '≈ 700 г (около 7 бр.)');
  assert.equal(quantity(list, 'Вода'), undefined);
});
test('reads weights in brackets, ranges, fractions and spoons', () => {
  assert.equal(L.measure('Кори', '1 пакет (400–500 г)').value, 500);
  assert.equal(L.measure('Прясно зеле', '1 средна глава (около 1 кг)').value, 1000);
  assert.equal(L.measure('Картофи', '1,2 кг').value, 1200);
  assert.deepEqual(L.measure('Олио', '1 1/2 с.л.'), { unit: 'ml', value: 22.5, approx: true });
  assert.equal(L.measure('Сол', 'на вкус'), null);
  assert.equal(L.scaleQuantity('1/2 ч.л.', 3), '1 1/2 ч.л.');
  assert.equal(L.scaleQuantity('300 г', 1.5), '450 г');
  assert.equal(L.scaleQuantity('на вкус', 2), 'на вкус');
});
test('reports dishes that have no recipe instead of hiding them', () => {
  assert.deepEqual(L.buildShopping(week('Няма', 'Няма2'), []).missing, ['Няма', 'Няма2']);
});
test('sorts confusing products into the right category', () => {
  const expected = { Sausage: 'meat', 'Солети': 'pantry', 'Кисело зеле': 'produce', Eggplant: 'produce', 'Фъстъчено масло': 'pantry', 'Кисело мляко': 'dairy', 'Сол': 'spices', 'Лук': 'produce', 'Черен пипер': 'spices', 'Царевица': 'pantry', 'Бял боб': 'pantry' };
  for (const [name, category] of Object.entries(expected)) assert.equal(L.classify(name), category, name);
});
const offer = (name, category, price = 1, discount = 0) => ({ name, category, unitPrice: price, discount, url: name });
test('matches products to offers without lookalikes', () => {
  const find = L.createOfferFinder([
    offer('CHEF SELECT Лазаня с кайма', 'household'), offer('Кайма смес 500 g', 'meat', 4.5, 31), offer('Домати сок 1 l', 'pantry'), offer('Чери домати', 'produce', 2.5),
    offer('PHILICON Домати Нарязани 400 g', 'pantry'), offer('РЕКОЛТА Кисело зеле 2.7 kg', 'produce'), offer('Багета с чесново масло', 'bakery'), offer('Кисели краставички', 'pantry'),
    offer('PILOS Синьо сирене', 'dairy'), offer('Българско бяло саламурено сирене 600 g', 'dairy'), offer('Кроасан с шунка и кашкавал', 'bakery'), offer('Пълнозърнест хляб', 'bakery')
  ]);
  const expected = { 'Смесена кайма': 'Кайма смес 500 g', Домат: 'Чери домати', 'Домати от консерва': 'PHILICON Домати Нарязани 400 g', 'Кисело зеле': 'РЕКОЛТА Кисело зеле 2.7 kg', 'Прясно зеле': undefined, Масло: undefined, Краставица: undefined, 'Бяло сирене': 'Българско бяло саламурено сирене 600 g', Кашкавал: undefined, 'Хляб': 'Пълнозърнест хляб' };
  for (const [name, title] of Object.entries(expected)) assert.equal(find(name)?.name, title, name);
});
test('offers steer the menu but do not break its rules', () => {
  const offers = [offer('Леща 500 g', 'pantry', 1, 40), offer('Пилешко филе', 'meat', 5, 40), offer('Спанак', 'produce', 2, 40)];
  const names = new Set(['Леща', 'Пилешко месо', 'Спанак']);
  const uses = name => recipes.find(recipe => recipe.name === name).ingredients.some(item => names.has(L.canonicalName(item.name)));
  let promoted = 0;
  let lunches = 0;
  for (let i = 0; i < 30; i += 1) {
    const runs = L.mainRuns(L.createMenu(recipes, { cooks: 4, offers }));
    assert.equal(new Set(runs.map(run => run.name)).size, 4);
    promoted += runs.filter(run => uses(run.name)).length;
    lunches += runs.filter(run => run.start % 2 === 0 && run.start > 0 && run.start < 10).length;
  }
  assert.ok(promoted >= 75, `${promoted} of 120 dishes use offers`);
  assert.ok(lunches <= 15, `${lunches} weekday lunches`);
});
test('shows which brochure products have too few dishes', () => {
  const rows = L.coverage([{ name: 'А', category: 'dinner', ingredients: [{ name: 'Смесена кайма' }] }], [offer('Кайма смес', 'meat'), offer('Нахут 400 g', 'pantry')]);
  assert.deepEqual(rows.map(row => [row.name, row.dishes]), [['Кайма', 1], ['Нахут', 0]]);
});
test('every built-in recipe can be shopped by amount', () => {
  for (const recipe of recipes) {
    assert.ok(recipe.servings >= 1 && recipe.instructions.length, recipe.name);
    for (const item of recipe.ingredients.filter(item => /\d/.test(item.quantity))) assert.ok(L.measure(item.name, item.quantity), `${recipe.name}: ${item.name} ${item.quantity}`);
  }
});
test('estimates the price in whole packs or by weight', () => {
  const cost = (name, measure, price, unit, value, title = name) => {
    const { total, packs } = L.estimateCost(name, new Map(unit ? [[unit, { value }]] : []), { name: title, measure, price });
    return [Math.round(total * 100) / 100, packs];
  };
  assert.deepEqual(cost('Кайма', '500 g', '2,29 €', 'g', 1200), [6.87, 3]);
  assert.deepEqual(cost('Кайма', '500 g/опаковка', '2,29 €', 'g', 1010), [4.58, 2]);
  assert.deepEqual(cost('Карфиол', 'Цена за kg', '1,70 €', 'g', 1500), [2.55, 0]);
  assert.deepEqual(cost('Лимони', 'кг', '0,84 €', 'g', 500), [0.42, 0]);
  assert.deepEqual(cost('Яйца', '30 бр.', '4,79 €', 'piece', 35), [9.58, 2]);
  assert.deepEqual(cost('Риба тон', '4 x 70 g', '2,69 €', 'g', 280), [2.69, 1]);
  assert.deepEqual(cost('Прясно мляко', '1 l', '1,39 €', 'ml', 400), [1.39, 1]);
  assert.deepEqual(cost('Кисело зеле', '2.7 kg', '3,79 €', 'g', 1000), [3.79, 1]);
  assert.deepEqual(cost('Пуешко месо', '≈ 4.2 kg', '4,39 €', 'g', 800, 'Цяла пуйка Цена за kg ≈ 4.2 kg'), [18.44, 0]);
  assert.deepEqual(cost('Сапун', '', '1,00 €'), [1, 1]);
});
test('the bill counts what is left and names products without a price', () => {
  const bill = L.estimateBill([{ name: 'А', category: 'meat', cost: { total: 3 } }, { name: 'Б', category: 'meat', done: true, cost: { total: 2 } }, { name: 'В', category: 'produce' }, { name: 'Сол', category: 'spices', cost: { total: 9 } }]);
  assert.deepEqual(bill, { total: 5, left: 3, priced: 2, unpriced: ['В'] });
});
