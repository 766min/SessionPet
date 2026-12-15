const assert = require('node:assert/strict');
const { test } = require('node:test');
const { arrangePets, basketPosition, clampToWorkArea, overlaps } = require('../src/core/pet-placement');

test('the basket uses the bottom right of the primary work area, including on a shifted display', () => {
  assert.deepEqual(basketPosition({ x: 0, y: 0, width: 1920, height: 1040 }), { x: 1856, y: 964 });
  assert.deepEqual(basketPosition({ x: -1920, y: 40, width: 1880, height: 1080 }), { x: -104, y: 1044 });
  assert.deepEqual(clampToWorkArea({ x: -500, y: 900 }, { x: 0, y: 0, width: 1280, height: 800 }), { x: 0, y: 732 });
});

test('the row keeps waiting and working pets ahead of idle pets and expands when space frees up', () => {
  const area = { x: -80, y: 40, width: 320, height: 180 };
  const session = (id, state, lastActivity) => ({ id, state, since: 0, lastActivity });
  const list = [
    session('oldest', 'idle', 30), session('idle', 'idle', 40), session('new-idle', 'idle', 50),
    session('old-waiting', 'waiting', 20), session('working', 'working', 10), session('waiting', 'waiting', 25),
  ];
  const resting = [session('at-rest', 'idle', 1)];
  const row = arrangePets(list, resting, area, 'basket');
  assert.deepEqual(row.visible.map((s) => s.id), ['waiting', 'old-waiting', 'working', 'new-idle']);
  assert.deepEqual(row.resting.map((s) => s.id), ['at-rest', 'idle', 'oldest']);
  const spots = Object.values(row.targets);
  assert.equal(row.targets.waiting.x, row.targets.basket.x - 64);
  for (const [index, spot] of spots.entries()) {
    assert.deepEqual(clampToWorkArea(spot, area), spot);
    assert.ok(spots.slice(index + 1).every((other) => !overlaps(spot, other)));
  }
  const after = arrangePets(list.filter((s) => s.id !== 'waiting'), resting, area, 'basket');
  assert.ok(after.targets.idle);
  assert.equal(after.targets.oldest, undefined);
});
