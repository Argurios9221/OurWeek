import test from 'node:test';
import assert from 'node:assert/strict';
import { isMonday, weekUpdate } from '../api/weeks.js';
import '../logic.js';
import { productUpdates } from '../api/products.js';

const plan = Array.from({ length: 7 }, (_, i) => ({ day: `Ден ${i}`, items: [['Закуска', 'А'], ['Обяд', 'Б'], ['Вечеря', 'Б']] }));
test('accepts only Mondays', () => {
  assert.ok(isMonday('2026-12-28'));
  for (const id of ['2026-12-27', '2026-13-01', 'x', '2026-12-28x']) assert.ok(!isMonday(id), id);
});
test('turns changes into atomic updates', () => {
  assert.deepEqual(weekUpdate({ type: 'check', id: 'лук', done: true }).update, { $addToSet: { checked: 'лук' } });
  assert.deepEqual(weekUpdate({ type: 'check', id: 'лук', done: false }).update, { $pull: { checked: 'лук' } });
  assert.deepEqual(weekUpdate({ type: 'add', item: { id: 'a', name: 'Сапун', category: 'bad' } }).filter, { 'items.id': { $ne: 'a' } });
  assert.deepEqual(weekUpdate({ type: 'plan', plan, cooks: 9, onlyIfEmpty: true }).filter, { plan: null });
  assert.equal(weekUpdate({ type: 'plan', plan }).update.$set.cooks, 4);
});
test('keeps the side salad of a dinner', () => {
  const withSide = plan.map(day => ({ ...day, items: [day.items[0], day.items[1], ['Вечеря', 'В', 'Салата']] }));
  assert.deepEqual(weekUpdate({ type: 'plan', plan: withSide }).plan, withSide);
  assert.deepEqual(weekUpdate({ type: 'plan', plan }).plan, plan);
});
test('rejects malformed and injected changes', () => {
  for (const op of [null, {}, { type: 'check', id: { $ne: 1 } }, { type: 'add', item: { id: 'a' } }, { type: 'plan', plan: plan.slice(1) }, { type: 'plan', plan: [...plan.slice(1), { day: 'x', items: [['a', { $gt: '' }]] }] }]) assert.equal(weekUpdate(op), null);
});
test('keeps a copy and the price of each product', () => {
  const [{ updateOne }] = productUpdates([{ url: 'u', name: 'Кайма', category: 'meat', priceValue: 2.29, oldPriceValue: 3.32, validFrom: 'a', validTo: 'b' }]);
  assert.equal(updateOne.filter._id, 'u');
  assert.deepEqual(updateOne.update.$addToSet.prices, { price: 2.29, oldPrice: 3.32, validFrom: 'a', validTo: 'b' });
});
test('the page applies changes like the server', () => {
  const apply = globalThis.OurWeek.applyWeekOp;
  let week = { checked: [], items: [] };
  for (const op of [{ type: 'add', item: { id: 'a' } }, { type: 'add', item: { id: 'a' } }, { type: 'check', id: 'a', done: true }, { type: 'check', id: 'a', done: true }]) week = apply(week, op);
  assert.deepEqual(week, { checked: ['a'], items: [{ id: 'a' }] });
  assert.deepEqual(apply(week, { type: 'remove', id: 'a' }), { checked: [], items: [] });
  week = apply(week, { type: 'plan', plan, cooks: 3, onlyIfEmpty: true });
  assert.equal(week.cooks, 3);
  assert.equal(apply(week, { type: 'plan', plan: [], cooks: 5, onlyIfEmpty: true }), week);
});
test('a new menu keeps the replaced one with its ticks', () => {
  const apply = globalThis.OurWeek.applyWeekOp;
  const other = plan.map(day => ({ ...day, items: [['Закуска', 'В'], ['Обяд', 'Г'], ['Вечеря', 'Г']] }));
  let week = apply({ plan, cooks: 4, checked: ['лук'], items: [] }, { type: 'plan', plan: other, cooks: 3 });
  assert.deepEqual(week.history.map(entry => [entry.plan, entry.cooks, entry.checked]), [[plan, 4, ['лук']]]);
  week = apply(week, { type: 'plan', plan, cooks: 4 });
  assert.deepEqual(week.history.map(entry => entry.plan), [other]);
  assert.equal(apply({ plan, checked: [], items: [] }, { type: 'plan', plan: other, minor: true }).history.length, 0);
  assert.equal(weekUpdate({ type: 'plan', plan, minor: true }).archive, false);
});
