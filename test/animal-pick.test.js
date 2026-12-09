const assert = require('node:assert/strict');
const { test } = require('node:test');
const { takenAnimals, settleAnimals } = require('../src/core/animal-pick');

const tools = ['claude-code', 'codex', 'openbot', 'grok', 'gemini', 'cursor'];

test('animals worn by other tools, defaults included, are taken', () => {
  const taken = takenAnimals(tools, { gemini: 'chick' }, 'openbot');
  assert.equal(taken.get('chick'), 'gemini');
  assert.equal(taken.get('cat'), 'claude-code'); // default, never picked
  assert.equal(taken.has('rabbit'), false); // openbot's own animal is not taken from itself
});

test('an old duplicate is settled: the latest pick keeps it, the other goes back to its default', () => {
  const chosen = { 'claude-code': 'hamster', codex: 'squirrel', grok: 'capybara', gemini: 'chick', openbot: 'chick' };
  assert.deepEqual(settleAnimals(tools, chosen), { 'claude-code': 'hamster', codex: 'squirrel', grok: 'capybara', openbot: 'chick' });
});

test('when the default is taken too, the first free animal is used', () => {
  const out = settleAnimals(tools, { codex: 'cat', 'claude-code': 'hamster', gemini: 'hamster' });
  const animals = tools.map((id) => out[id] || require('../src/core/skins').animalOf(id));
  assert.equal(new Set(animals).size, tools.length);
  assert.equal(out.gemini, 'hamster');
});

test('no duplicates means nothing changes', () => {
  const chosen = { openbot: 'chick', codex: 'capybara' };
  assert.deepEqual(settleAnimals(tools, chosen), chosen);
});

test('a picked animal pushes a tool that only wore it by default to a free one', () => {
  // codex picked squirrel, which is grok's default: grok moves, codex keeps it
  const out = settleAnimals(tools, { codex: 'squirrel' });
  assert.equal(out.codex, 'squirrel');
  assert.ok(out.grok && out.grok !== 'squirrel');
});
