const assert = require('node:assert/strict');
const { test } = require('node:test');
const { takenAnimals, settleAnimals, claimAnimal } = require('../src/core/animal-pick');
const { createHomeSettings } = require('../src/main/home-settings');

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

test('an LLM that is off holds no animal: the ones still on may wear it', () => {
  const on = ['claude-code', 'openbot']; // codex is off, so its hamster is free
  assert.equal(takenAnimals(on, {}, 'claude-code').has('hamster'), false);
});

test('settling only moves LLMs that are on and keeps the picks of the ones that are off', () => {
  const chosen = { gemini: 'cat', 'claude-code': 'hamster' };
  assert.deepEqual(settleAnimals(['claude-code', 'openbot'], chosen), chosen);
});

test('switched back on: keeps its animal when free, else its default, else the first free one', () => {
  assert.equal(claimAnimal(['claude-code', 'codex'], { codex: 'chick' }, 'codex').codex, 'chick');
  // claude-code took the hamster (codex's default) while codex was off: codex moves to a free one
  const out = claimAnimal(['claude-code', 'codex'], { 'claude-code': 'hamster' }, 'codex');
  assert.equal(out['claude-code'], 'hamster');
  assert.ok(out.codex && out.codex !== 'hamster');
  // codex picked the cat while claude-code was off: claude-code comes back, codex keeps the cat
  const back = claimAnimal(['claude-code', 'codex'], { codex: 'cat' }, 'claude-code');
  assert.equal(back.codex, 'cat');
  assert.ok(back['claude-code'] && back['claude-code'] !== 'cat');
  // a pick that went back to the default is stored as "no pick"
  assert.deepEqual(claimAnimal(['claude-code', 'codex'], { codex: 'chick', 'claude-code': 'chick' }, 'claude-code'), { codex: 'chick' });
});

test('home screen: an off LLM cannot pick, and switching it on moves it off a taken animal', () => {
  const settings = { providers: { codex: false }, animals: { 'claude-code': 'hamster' } };
  const active = () => ['claude-code', 'codex'].filter((id) => settings.providers[id] !== false);
  const update = createHomeSettings({
    settings, providerIds: ['claude-code', 'codex'], activeIds: active, hookProviders: {},
    saveSettings: () => true, refresh: () => {},
  });
  assert.match(update('animal:codex', 'chick'), /켠 다음/);
  assert.equal(update('provider:codex', true), null);
  assert.equal(settings.animals['claude-code'], 'hamster');
  assert.ok(settings.animals.codex && settings.animals.codex !== 'hamster');
});
