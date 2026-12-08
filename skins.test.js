const assert = require('node:assert/strict');
const { test } = require('node:test');
const Skins = require('./renderer/skins');

const HEX = /^#[0-9a-f]{6}$/i;

test('every tool has a name and an animal with palettes and an emoji', () => {
  for (const [id, t] of Object.entries(Skins.TOOLS)) {
    assert.ok(t.name, `${id} has a name`);
    const animal = Skins.ANIMALS[t.animal];
    assert.ok(animal, `${id} maps to a known animal`);
    assert.ok(animal.emoji && animal.name, `${t.animal} has emoji and name`);
    assert.ok(Skins.paletteNames(t.animal).length > 0, `${t.animal} has palettes`);
  }
});

test('every palette gives the full set of colours', () => {
  for (const animal of Object.keys(Skins.ANIMALS)) {
    for (const name of Skins.paletteNames(animal)) {
      const c = Skins.colors(animal, name);
      for (const key of ['W', 'S', 'P', 'p']) assert.match(c[key], HEX, `${animal}/${name}.${key}`);
    }
  }
});

test('a picked animal overrides the default; a missing or bad pick falls back', () => {
  assert.equal(Skins.animalFor('codex', { codex: 'monkey' }), 'monkey');
  assert.equal(Skins.animalFor('codex', { 'claude-code': 'dog' }), 'hamster');
  assert.equal(Skins.animalFor('codex', { codex: 'dragon' }), 'hamster');
  assert.equal(Skins.animalFor('codex', { codex: 'toString' }), 'hamster');
  assert.equal(Skins.animalFor('codex', undefined), 'hamster');
  assert.equal(Skins.animalFor('fake-llm', { 'fake-llm': 'rabbit' }), 'rabbit');
});

test('an unknown or fake tool still gets a working skin', () => {
  const t = Skins.tool('fake-llm');
  assert.equal(t.name, 'fake-llm');
  assert.equal(Skins.animalOf('fake-llm'), 'cat');
  assert.deepEqual(Skins.colors('cat', 'no-such-palette'), Skins.colors('cat', Skins.paletteNames('cat')[0]));
  assert.deepEqual(Skins.colors('dragon', null), Skins.colors('cat', Skins.paletteNames('cat')[0]));
});
