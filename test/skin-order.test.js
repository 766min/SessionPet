const assert = require('node:assert/strict');
const { test } = require('node:test');
const Skins = require('../src/core/skins');
const { pickSkin } = require('../src/core/skin-order');

// open n sessions of one animal in a row, like the app does
function openMany(animal, n) {
  const skins = Skins.paletteNames(animal);
  const taken = [];
  for (let i = 0; i < n; i += 1) {
    const palette = pickSkin(skins, animal, taken);
    taken.push({ animal, palette });
  }
  return taken.map((s) => s.palette);
}

test('new pets take skins in table order, then start again from skin 1', () => {
  for (const animal of Object.keys(Skins.ANIMALS)) {
    const skins = Skins.paletteNames(animal);
    assert.deepEqual(openMany(animal, skins.length * 2 + 1), [...skins, ...skins, skins[0]], animal);
  }
});

test('the first free skin is reused when an earlier pet leaves', () => {
  for (const animal of Object.keys(Skins.ANIMALS)) {
    const skins = Skins.paletteNames(animal);
    assert.equal(pickSkin(skins, animal, [{ animal, palette: skins[1] }]), skins[0], animal);
  }
});

test('the same skin name can be used by different animals', () => {
  const cats = Skins.paletteNames('cat');
  assert.equal(pickSkin(cats, 'cat', [
    { animal: 'cat', palette: 'apricot' },
    { animal: 'hamster', palette: 'gray' },
  ]), 'gray');
});
