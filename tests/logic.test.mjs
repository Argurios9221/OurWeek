import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import '../logic.js';

const L = globalThis.OurWeek;
const read = name => JSON.parse(fs.readFileSync(new URL(`../api/data/${name}`, import.meta.url)));
const details = new Map(read('recipe-details.json').map(recipe => [recipe.name, recipe]));
const recipes = read('seed-recipes.json').map(recipe => ({ ...recipe, ingredients: details.get(recipe.name).ingredients.map(([name, quantity]) => ({ name, quantity })) }));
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
  let hits = 0;
  for (let i = 0; i < 30; i += 1) {
    let seed = i + 1;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const [variant] = L.createVariants(recipes, { cooks: 4, offers, random });
    const runs = L.mainRuns(variant.plan);
    assert.equal(runs.length, 4);
    if (runs.some(run => run.name === 'Яхния от леща и спанак') && runs.some(run => run.name === 'Пилешка супа')) hits += 1;
  }
  assert.ok(hits >= 27, `${hits} of 30`);
});
test('gives three different weeks', () => {
  const variants = L.createVariants(recipes, { cooks: 4 });
  assert.equal(variants.length, 3);
  assert.equal(new Set(variants.map(({ plan }) => L.mainRuns(plan).map(run => run.name).sort().join())).size, 3);
});
test('the light week has little meat and weekday cooking happens in the evening', () => {
  let heavy = 0;
  let lunches = 0;
  for (let i = 0; i < 20; i += 1) {
    const plan = L.createVariants(recipes, { cooks: 4 }).at(-1).plan;
    for (const run of L.mainRuns(plan)) {
      if (['mince', 'meat'].includes(L.dishGroup(recipes.find(recipe => recipe.name === run.name)))) heavy += 1;
      if (run.start % 2 === 0 && run.start > 0 && run.start < 10) lunches += 1;
    }
  }
  assert.ok(heavy <= 40 && lunches <= 10, `meat ${heavy}, weekday lunches ${lunches}`);
});
