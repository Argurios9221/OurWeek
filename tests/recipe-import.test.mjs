import test from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import { importRecipeFromUrl, inferTags, parseIngredient, splitLongStep } from '../api/recipe-import.js';

test('separates Bulgarian and English units from the product', () => {
  const cases = {
    '500 г брашно': ['500 г', 'брашно'], '2 с.л. олио': ['2 с.л.', 'олио'], '3 бр. яйца': ['3 бр.', 'яйца'],
    '200 мл мляко': ['200 мл', 'мляко'], '1 1/2 cups sugar': ['1 1/2 cups', 'sugar'], '500 g flour': ['500 g', 'flour'],
    '2-3 скилидки чесън': ['2-3 скилидки', 'чесън'], '4 глави лук': ['4', 'глави лук'], 'сол на вкус': ['', 'сол на вкус']
  };
  for (const [text, [quantity, name]] of Object.entries(cases)) assert.deepEqual(parseIngredient(text), { name, quantity }, text);
});
test('does not call meat dishes vegetarian', () => {
  for (const name of ['Мусака с кайма', 'Агнешко печено', 'Спагети с бекон', 'Ham omelette', 'Shrimp rice']) assert.ok(!inferTags({ name }, []).includes('vegetarian'), name);
  assert.ok(inferTags({ name: 'Супа от картофи' }, []).includes('vegetarian'));
});
test('keeps the whole text of a long step', () => {
  const text = 'Разбъркай добре сместа. '.repeat(150).trim();
  const steps = splitLongStep(text);
  assert.ok(steps.every(step => step.length <= 1000));
  assert.equal(steps.join(' '), text);
});
test('imports a page, and an invalid redirect is an error instead of a crash', async t => {
  t.mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  const page = '<script type="application/ld+json">{"@type":"Recipe","name":"Тест","recipeYield":"4","recipeIngredient":["500 г кайма"],"recipeInstructions":"Изпечи."}</script>';
  const reply = (statusCode, headers, body) => (_url, options, callback) => {
    options.lookup('x', { all: true }, (_error, list) => assert.deepEqual(list, [{ address: '93.184.216.34', family: 4 }]));
    const response = Object.assign(new EventEmitter(), { statusCode, headers, resume() {}, destroy() {} });
    setImmediate(() => { callback(response); if (body) { response.emit('data', Buffer.from(body)); response.emit('end'); } });
    return Object.assign(new EventEmitter(), { destroy() {} });
  };
  const get = t.mock.method(https, 'get', reply(200, { 'content-type': 'text/html' }, page));
  const recipe = await importRecipeFromUrl('https://example.com/', 'dinner');
  assert.deepEqual([recipe.name, recipe.servings, recipe.ingredients[0].quantity], ['Тест', 4, '500 г']);
  get.mock.mockImplementation(reply(302, { location: 'http://[' }));
  await assert.rejects(importRecipeFromUrl('https://example.com/', 'dinner'), { statusCode: 422 });
});
