const test = require('node:test');
const assert = require('node:assert/strict');
const { pickMembers, clampOffset, moveGroup, fitsArea } = require('../src/core/group-drag');

const area = { x: 0, y: 0, width: 1280, height: 800 };
const item = (id, x, y, displayId = 1) => ({ id, pos: { x, y }, displayId });

test('the group is the dragged pet plus the pets and basket on the same display', () => {
  const members = pickMembers('a', [item('b', 400, 500), item('a', 100, 300), item('basket', 1216, 724), item('far', 1500, 300, 2)]);
  assert.deepEqual(members.map((m) => m.id), ['a', 'b', 'basket']);
  assert.deepEqual(members[0], { id: 'a', x: 100, y: 300 });
});

test('an unknown dragged pet gives an empty group', () => {
  assert.deepEqual(pickMembers('x', [item('a', 0, 0)]), []);
});

test('every member moves by the same distance', () => {
  const members = pickMembers('a', [item('a', 100, 300), item('b', 400, 500)]);
  assert.deepEqual(moveGroup(members, 50, -30, area), [{ id: 'a', x: 150, y: 270 }, { id: 'b', x: 450, y: 470 }]);
});

test('the whole group stops when its first member reaches an edge and keeps its shape', () => {
  const members = pickMembers('a', [item('a', 100, 300), item('b', 400, 500), item('basket', 1216, 724)]);
  const left = moveGroup(members, -1000, 0, area);
  assert.deepEqual(left.map((m) => m.x), [0, 300, 1116]);
  const right = moveGroup(members, 1000, 0, area);
  assert.deepEqual(right.map((m) => m.x), [108, 408, 1224]);
  const up = moveGroup(members, 0, -1000, area);
  assert.deepEqual(up.map((m) => m.y), [0, 200, 424]);
  const down = moveGroup(members, 0, 1000, area);
  assert.deepEqual(down.map((m) => m.y), [308, 508, 732]);
});

test('the stop edge follows the pet size', () => {
  const members = pickMembers('a', [item('a', 100, 300), item('b', 400, 500)]);
  assert.deepEqual(moveGroup(members, 5000, 5000, area, 200).map((m) => [m.x, m.y]), [[868, 464], [1168, 664]]);
});

test('a group standing on a display with an offset stays inside that display', () => {
  const second = { x: 1280, y: -100, width: 1920, height: 1080 };
  const members = pickMembers('a', [item('a', 1400, 0, 2), item('b', 1700, 200, 2)]);
  const moved = moveGroup(members, -5000, -5000, second);
  assert.deepEqual(moved.map((m) => [m.x, m.y]), [[1280, -100], [1580, 100]]);
});

test('a group that is already wider than the area does not jump', () => {
  const narrow = { x: 0, y: 0, width: 100, height: 100 };
  const members = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 300, y: 0 }];
  assert.deepEqual(clampOffset(50, 0, members, narrow), { dx: 0, dy: 0 });
});

test('the same group fits a lower display next to the first one and stops together at its edges', () => {
  const lower = { x: 1280, y: 0, width: 1280, height: 600 };
  const members = pickMembers('a', [item('a', 100, 300), item('b', 400, 500), item('basket', 1216, 724)]);
  const moved = moveGroup(members, 1300, 0, lower);
  assert.deepEqual(moved.map((m) => [m.x, m.y]), [[1388, 108], [1688, 308], [2504, 532]]);
});

test('a group fits an area only when it is not wider or taller than it', () => {
  const members = pickMembers('a', [item('a', 100, 300), item('b', 400, 500)]);
  assert.equal(fitsArea(members, { x: 0, y: 0, width: 1280, height: 800 }), true);
  assert.equal(fitsArea(members, { x: 0, y: 0, width: 1280, height: 250 }), false);
  assert.equal(fitsArea(members, { x: 0, y: 0, width: 300, height: 800 }), false);
});
