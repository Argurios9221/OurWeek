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

const names = (plan, meal) => L.mealRuns(plan, meal).map(run => run.name);
const find = name => recipes.find(recipe => recipe.name === name);
test('no dish lasts more than two days and lunch is never dinner', () => {
  for (const cooks of [3, 4, 5]) for (let i = 0; i < 25; i += 1) {
    const plan = L.createMenu(recipes, { cooks });
    assert.ok(L.isFullWeek(plan));
    assert.equal(new Set(L.cookingDays(plan, cooks).values()).size, cooks);
    const mains = [...L.mealRuns(plan, 'lunch'), ...L.mealRuns(plan, 'dinner')];
    assert.equal(new Set(mains.map(run => run.name)).size, mains.length);
    assert.ok(mains.every(run => run.length <= 2 && run.portions <= 4));
  }
});
test('lunch is filling, dinner is light and has a salad', () => {
  for (let i = 0; i < 25; i += 1) {
    const plan = L.createMenu(recipes, { cooks: 3 });
    assert.ok(names(plan, 'lunch').every(name => L.mealOf(find(name)) === 'lunch'));
    assert.ok(names(plan, 'dinner').every(name => L.mealOf(find(name)) === 'dinner'));
    for (const day of plan) assert.equal(Boolean(day.items[2][2]), !find(day.items[2][1]).tags.includes('salad'));
    const groups = names(plan, 'lunch').map(name => L.dishGroup(find(name)));
    assert.ok(new Set(groups).size >= 3, groups.join());
  }
  const expected = { Мусака: 'lunch', 'Картофи огретен': 'lunch', 'Пилешка супа': 'dinner', 'Скара с готова салата': 'lunch', 'Тиквички с яйца на фурна': 'dinner', 'Бисквитена торта с баварски крем': 'dessert', 'Шопска салата': 'side' };
  for (const [name, meal] of Object.entries(expected)) assert.equal(L.mealOf(find(name)), meal, name);
});
test('breakfast is for one and changes every day between the three usual kinds', () => {
  for (let i = 0; i < 25; i += 1) {
    const runs = L.mealRuns(L.createMenu(recipes), 'breakfast');
    assert.equal(runs.length, 7);
    assert.ok(runs.every(run => run.portions === 1 && /яйца с бекон|Смути|^Овесена каша/.test(run.name)));
    for (const kind of [/бекон/, /Смути/, /^Овесена/]) assert.ok(runs.filter(run => kind.test(run.name)).length >= 2);
  }
});
test('exactly one new recipe a week until all have been tried', () => {
  const count = (plan, tried) => [...L.planNames(plan)].filter(name => L.isNew(find(name), tried)).length;
  for (let i = 0; i < 25; i += 1) assert.equal(count(L.createMenu(recipes, { cooks: 3 })), 1);
  const tried = new Set(recipes.map(recipe => recipe.name));
  assert.equal(count(L.createMenu(recipes, { tried }), tried), 0);
});
test('works with a tiny collection', () => {
  assert.equal(L.createMenu([]), null);
  assert.ok(L.isFullWeek(L.createMenu([{ name: 'А', category: 'breakfast' }, { name: 'Б', category: 'lunch' }])));
});
test('a swap changes only the chosen meal', () => {
  for (let i = 0; i < 15; i += 1) for (const meal of ['breakfast', 'lunch', 'dinner']) {
    const plan = L.createMenu(recipes, { cooks: 3 });
    const next = L.swapMeal(plan, meal, recipes, { cooks: 3 });
    for (const other of ['breakfast', 'lunch', 'dinner'].filter(key => key !== meal)) assert.deepEqual(L.mealRuns(next, other), L.mealRuns(plan, other));
    assert.notDeepEqual(names(next, meal), names(plan, meal));
    if (meal !== 'breakfast') assert.ok(!names(next, meal).some(name => names(plan, meal).includes(name)));
    assert.deepEqual([...L.cookingDays(next, 3).values()].sort(), [...L.cookingDays(plan, 3).values()].sort());
    const one = L.swapMeal(plan, meal, recipes, { start: L.mealRuns(plan, meal)[1].start });
    const changed = names(one, meal).filter((name, index) => name !== names(plan, meal)[index]);
    assert.equal(changed.length, 1);
  }
});
test('a menu from the old version still works', () => {
  const old = week('Овесена каша с банан', 'Мусака');
  assert.equal(L.cookPortions(old).get('Мусака'), 28);
  const next = L.swapMeal(old, 'dinner', recipes, { cooks: 3 });
  assert.ok(names(next, 'dinner').length === 4 && !names(next, 'dinner').includes('Мусака'));
});
test('salads are on the shopping list', () => {
  const plan = week('З', 'О').map(day => ({ ...day, items: [day.items[0], day.items[1], ['Вечеря', 'О', 'С']] }));
  const list = L.buildShopping(plan, [{ name: 'С', category: 'side', servings: 2, ingredients: [{ name: 'Кисело мляко', quantity: '100 г' }] }]);
  assert.equal(quantity(list, 'Кисело мляко'), '700 г');
});
test('totals follow portions, not the number of times a recipe appears', () => {
  const list = L.buildShopping(week('З', 'О'), [
    { name: 'З', category: 'breakfast', servings: 2, ingredients: [{ name: 'Яйце', quantity: '1 бр.' }, { name: 'Прясно мляко', quantity: '200 мл' }] },
    { name: 'О', category: 'lunch', servings: 4, ingredients: [{ name: 'Смесена кайма', quantity: '500 г' }, { name: 'Кайма', quantity: '0,1 кг' }, { name: 'Морков', quantity: '1 бр.' }, { name: 'Вода', quantity: '1 л' }] }
  ]);
  assert.equal(quantity(list, 'Яйца'), '4 бр.');
  assert.equal(quantity(list, 'Прясно мляко'), '700 мл');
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
  const products = new Set(['Леща', 'Пилешко месо', 'Спанак']);
  const uses = name => recipes.find(recipe => recipe.name === name).ingredients.some(item => products.has(L.canonicalName(item.name)));
  let promoted = 0;
  for (let i = 0; i < 30; i += 1) {
    const plan = L.createMenu(recipes, { cooks: 4, offers });
    const mains = [...names(plan, 'lunch'), ...names(plan, 'dinner')];
    assert.equal(new Set(mains).size, 8);
    promoted += mains.filter(uses).length;
  }
  assert.ok(promoted >= 100, `${promoted} of 240 dishes use offers`);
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
