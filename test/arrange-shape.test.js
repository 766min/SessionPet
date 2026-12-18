const assert = require('node:assert/strict');
const { test } = require('node:test');
const { arrangePets, basketPosition, clampToWorkArea, overlaps, petSize } = require('../src/core/pet-placement');
const { DISPLAY_DEFAULTS, displaySettings, validDisplaySetting } = require('../src/core/display-settings');
const { createHomeSettings } = require('../src/main/home-settings');

const SCREENS = [{ w: 1366, h: 728 }, { w: 1707, h: 960 }, { w: 1920, h: 1040 }];
const session = (n) => ({ id: `s${String(n).padStart(2, '0')}`, state: ['waiting', 'working', 'idle'][n % 3], since: 0, lastActivity: 1000 - n });
const sessions = (count) => Array.from({ length: count }, (_, n) => session(n));
const SHAPES = ['row', 'rows', 'tower'];

// the row layout exactly as dev computed it before shapes existed
function legacyRow(visible, resting, area, basketId, heldId, scale) {
  const basket = basketPosition(area, scale);
  const { step } = petSize(scale);
  const capacity = Math.floor((basket.x - area.x) / step);
  const priority = { waiting: 0, working: 1 };
  const ordered = [...visible].sort((a, b) => ((priority[a.state] ?? 2) - (priority[b.state] ?? 2)
    || (b.lastActivity ?? b.since) - (a.lastActivity ?? a.since) || a.id.localeCompare(b.id)));
  const held = ordered.findIndex(({ id }) => id === heldId);
  if (capacity && held >= capacity) { const [dragged] = ordered.splice(held, 1); ordered.splice(capacity - 1, 0, dragged); }
  const row = ordered.slice(0, capacity);
  const targets = Object.fromEntries(row.map(({ id }, index) => [id, { x: basket.x - (index + 1) * step, y: basket.y }]));
  targets[basketId] = basket;
  return { visible: row, resting: [...resting, ...ordered.slice(capacity)], targets };
}

for (const { w, h } of SCREENS) for (const scale of [100, 175]) for (const count of [8, 15, 25]) for (const shape of SHAPES) {
  test(`${shape}: ${w}x${h} at ${scale}% with ${count} pets has no overlap, stays on screen and sends only the extra pets to the basket`, () => {
    const area = { x: 0, y: 0, width: w, height: h };
    const list = sessions(count);
    const result = arrangePets(list, [], area, 'basket', undefined, scale, shape);
    const spots = Object.values(result.targets);
    for (const [index, spot] of spots.entries()) {
      assert.deepEqual(clampToWorkArea(spot, area, scale), spot);
      assert.ok(spots.slice(index + 1).every((other) => !overlaps(spot, other, scale)), `overlap at ${JSON.stringify(spot)}`);
    }
    assert.equal(result.visible.length + result.resting.length, count);
    // a pet only goes to the basket when every spot is taken
    const shown = result.visible.length;
    if (result.resting.length) {
      const bigger = arrangePets(sessions(shown + 1), [], area, 'basket', undefined, scale, shape);
      assert.equal(bigger.visible.length, shown);
    } else assert.equal(shown, count);
    // priority: waiting, working, then resting
    const rank = (s) => ({ waiting: 0, working: 1 }[s.state] ?? 2);
    const order = [...result.visible, ...result.resting];
    assert.ok(order.every((s, i) => i === 0 || rank(order[i - 1]) <= rank(s)));
    const basket = basketPosition(area, scale);
    const columns = Math.floor((basket.x - area.x) / petSize(scale).step);
    const raised = result.visible.filter((s) => result.targets[s.id].y < basket.y).length;
    if (shape === 'rows') assert.equal(raised, Math.max(0, Math.min(count, columns * Math.min(3, Math.floor(basket.y / (petSize(scale).height + petSize(scale).gap)) + 1)) - columns));
    if (shape === 'tower') assert.ok(raised >= Math.min(count, 2) - 1 && raised > 0, 'a tower rises above the basket row');
    if (shape === 'row') assert.deepEqual(result, legacyRow(list, [], area, 'basket', undefined, scale));
  });
}

test('rows fill the basket row first, then go up, three rows at most', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const { step, height, gap } = petSize(100);
  const basket = basketPosition(area, 100);
  const full = arrangePets(sessions(200), [], area, 'basket', undefined, 100, 'rows');
  const ys = new Set(Object.values(full.targets).map((p) => p.y));
  assert.equal(ys.size, 3);
  assert.equal(Math.min(...ys), basket.y - 2 * (height + gap));
  const two = arrangePets(sessions(30), [], area, 'basket', undefined, 100, 'rows');
  assert.equal(two.targets.s00.x, basket.x - step);
  assert.equal(two.targets.s00.y, basket.y);
  const columns = Math.floor((basket.x - area.x) / step);
  assert.equal(two.targets[`s${String(columns).padStart(2, '0')}`].y, basket.y - (height + gap));
});

test('a tower stands above the basket and never rises above half of the work area', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const { height, gap } = petSize(100);
  const basket = basketPosition(area, 100);
  const result = arrangePets(sessions(25), [], area, 'basket', undefined, 100, 'tower');
  const spots = result.visible.map((s) => result.targets[s.id]);
  assert.equal(spots[0].x, basket.x);
  assert.equal(spots[0].y, basket.y - (height + gap));
  for (const spot of spots) assert.ok(spot.y + height >= area.y + area.height - area.height / 2 - gap - height, 'above the half line');
  assert.ok(spots.some((s) => s.x < basket.x), 'the next tower starts to the left');
});

test('a tower still rises on a short work area at a big pet size', () => {
  const area = { x: 0, y: 0, width: 1366, height: 472 };
  const basket = basketPosition(area, 200);
  const tower = arrangePets(sessions(8), [], area, 'basket', undefined, 200, 'tower');
  const row = arrangePets(sessions(8), [], area, 'basket', undefined, 200, 'row');
  const spots = Object.values(tower.targets);
  assert.ok(spots.some((spot) => spot.y < basket.y), 'some pet stands above the basket row');
  assert.ok(tower.visible.length > row.visible.length || spots.some((spot) => spot.x === basket.x));
  for (const [index, spot] of spots.entries()) {
    assert.deepEqual(clampToWorkArea(spot, area, 200), spot);
    assert.ok(spots.slice(index + 1).every((other) => !overlaps(spot, other, 200)));
  }
});

test('a dragged pet stays visible in every shape', () => {
  const area = { x: 0, y: 0, width: 1366, height: 728 };
  for (const shape of SHAPES) {
    const list = sessions(200);
    const result = arrangePets(list, [], area, 'basket', 's199', 100, shape);
    assert.ok(result.visible.some((s) => s.id === 's199'), shape);
  }
});

test('an unknown shape falls back to one row', () => {
  const area = { x: 0, y: 0, width: 1366, height: 728 };
  assert.deepEqual(arrangePets(sessions(10), [], area, 'basket', undefined, 100, 'spiral'), arrangePets(sessions(10), [], area, 'basket', undefined, 100, 'row'));
});

test('arrangeShape: default row, three valid values, bad values and old files fall back', () => {
  assert.equal(DISPLAY_DEFAULTS.arrangeShape, 'row');
  for (const ok of SHAPES) assert.equal(validDisplaySetting('arrangeShape', ok), true);
  for (const bad of ['spiral', '', 1, null, undefined, true]) assert.equal(validDisplaySetting('arrangeShape', bad), false, String(bad));
  assert.equal(displaySettings({ arrangeMode: true }).arrangeShape, 'row');
  assert.equal(displaySettings({ arrangeShape: 'tower' }).arrangeShape, 'tower');
  assert.equal(displaySettings({ arrangeShape: 'spiral' }).arrangeShape, 'row');
});

test('the home settings save arrangeShape, refuse bad values and reset it', () => {
  const settings = { ...DISPLAY_DEFAULTS, providers: {}, animals: {} };
  const saved = [];
  const update = createHomeSettings({ settings, providerIds: [], hookProviders: {}, saveSettings: (s) => { saved.push(s); return true; }, refresh() {} });
  assert.ok(update('arrangeShape', 'spiral'));
  assert.ok(update('arrangeShape', 3));
  assert.equal(saved.length, 0);
  assert.equal(update('arrangeShape', 'tower'), null);
  assert.equal(settings.arrangeShape, 'tower');
  assert.equal(saved.at(-1).arrangeShape, 'tower');
  assert.equal(update('resetSettings', true), null);
  assert.equal(settings.arrangeShape, 'row');
});

test('the shape is wired through main and the home screen', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('src/main/main.js'), /arrangePets\(.*settings\.petScale, shape\)/);
  assert.match(read('src/renderer/home/home.html'), /name="arrangeShape" value="row"[\s\S]*value="rows"[\s\S]*value="tower"/);
  assert.match(read('src/renderer/home/home.js'), /change\('arrangeShape'/);
  assert.match(read('src/renderer/home/home.js'), /arrangeShape: 'row'/);
});
