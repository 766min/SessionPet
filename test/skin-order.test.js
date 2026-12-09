const assert = require('node:assert/strict');
const { test } = require('node:test');
const Skins = require('../src/core/skins');
const { pickSkin } = require('../src/core/skin-order');

// open n sessions of one animal in a row, like the app does
function openMany(animal, n) {
  const skins = Skins.paletteNames(animal);
  const taken = [];
  for (let i = 0; i < n; i += 1) {
    const palette = pickSkin(skins, animal, null, taken, taken.at(-1)?.palette);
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

test('every animal continues from the last skin even when earlier sessions leave', () => {
  for (const animal of Object.keys(Skins.ANIMALS)) {
    const skins = Skins.paletteNames(animal);
    assert.equal(pickSkin(skins, animal, null, [], skins[1]), skins[2], animal);
    const occupied = [{ animal, palette: skins[2] }];
    assert.equal(pickSkin(skins, animal, null, occupied, skins[1]), skins[3], animal);
    assert.equal(pickSkin(skins, animal, null, [], skins.at(-1)), skins[0], animal);
  }
});

test('a session keeps its saved skin only while it wears the same animal', () => {
  const cats = Skins.paletteNames('cat');
  assert.equal(pickSkin(cats, 'cat', { animal: 'cat', palette: cats[3] }, []), cats[3]);
  // "gray" is also a hamster skin: a session that was a hamster starts fresh as a cat
  assert.equal(pickSkin(cats, 'cat', { animal: 'hamster', palette: 'gray' }, []), cats[0]);
  // a skin removed from the table is not kept
  assert.equal(pickSkin(cats, 'cat', { animal: 'cat', palette: 'gone' }, []), cats[0]);
});

test('two OpenBot chicks saved with the same skin restore with different skins', () => {
  const skins = Skins.paletteNames('chick');
  const saved = { animal: 'chick', palette: 'yellow' };
  const first = pickSkin(skins, 'chick', saved, []);
  const second = pickSkin(skins, 'chick', saved, [{ animal: 'chick', palette: first }]);
  assert.deepEqual([first, second], ['yellow', 'shell']);
});

test('skins worn by other animals or resting sessions are counted per animal', () => {
  const cats = Skins.paletteNames('cat');
  // a resting cat in the basket still holds skin 1, so the next cat gets skin 2
  assert.equal(pickSkin(cats, 'cat', null, [{ animal: 'cat', palette: cats[0] }]), cats[1]);
  // a hamster wearing "gray" does not use up the cat's gray
  assert.equal(pickSkin(cats, 'cat', null, [{ animal: 'hamster', palette: cats[0] }]), cats[0]);
  // when a skin frees up it is handed out again first
  assert.equal(pickSkin(cats, 'cat', null, [{ animal: 'cat', palette: cats[0] }, { animal: 'cat', palette: cats[2] }]), cats[1]);
});
