import test from 'node:test';
import assert from 'node:assert/strict';
import { saveRecipes, suggestRecipes } from '../api/ai-recipes.js';

const recipe = (name, sourceUrl) => ({ name, category: 'dinner', tags: ['beef', 'made-up'], servings: 4, ingredients: [{ name: 'Кайма', quantity: '500 г' }, { name: 'Ориз', quantity: '200 г' }], instructions: ['Сготви.'], sourceUrl, offers: ['Кайма 500 г', 'Няма такава'] });
function fakeClient(responses) {
  const requests = [];
  return { requests, beta: { messages: { stream(params) { requests.push(structuredClone(params)); return { finalMessage: async () => responses[requests.length - 1] }; } } } };
}
const options = { offers: [{ name: 'Кайма 500 г', price: '2,29 €' }], existing: ['Мусака'] };

test('resumes a paused search, keeps only recipes with a real source and counts the cost', async () => {
  const client = fakeClient([
    { stop_reason: 'pause_turn', container: { id: 'c1' }, usage: { input_tokens: 1e6, server_tool_use: { web_search_requests: 2 } }, content: [{ type: 'web_search_tool_result', content: [{ url: 'https://site.bg/a/' }] }] },
    { stop_reason: 'end_turn', usage: { output_tokens: 1e5 }, content: [{ type: 'text', text: 'Търся…' }, { type: 'text', text: JSON.stringify({ recipes: [recipe('Ориз с кайма', 'https://site.bg/a'), recipe('Измислена', 'https://site.bg/none'), recipe('Мусака', 'https://site.bg/a')] }) }] }
  ]);
  let cost = 0;
  const found = await suggestRecipes({ ...options, client, onCost: amount => { cost += amount; } });
  assert.deepEqual(found.map(item => item.name), ['Ориз с кайма']);
  assert.deepEqual([found[0].tags, found[0].offers], [['beef'], ['Кайма 500 г']]);
  assert.equal(client.requests[1].container, 'c1');
  assert.equal(client.requests[1].messages.length, 2);
  assert.ok(Math.abs(cost - 7.52) < 1e-9);
});
test('does not use an unfinished or refused answer', async () => {
  for (const stop_reason of ['refusal', 'max_tokens', 'schema_enforcement_failed']) await assert.rejects(suggestRecipes({ ...options, client: fakeClient([{ stop_reason, usage: {}, content: [] }]) }));
});
test('saves every found recipe even when one fails', async () => {
  const stored = [];
  const saved = await saveRecipes([{ name: 'А', offers: ['x'] }, { name: 'Б', offers: [] }, { name: 'В', offers: [] }], async item => { if (item.name === 'Б') throw new Error('duplicate'); stored.push(item); });
  assert.deepEqual(stored, [{ name: 'А' }, { name: 'В' }]);
  assert.deepEqual(saved.map(item => item.name), ['А', 'В']);
});
