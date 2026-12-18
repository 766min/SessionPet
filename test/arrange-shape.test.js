const assert = require('node:assert/strict');
const { test } = require('node:test');
const { arrangePets, basketPosition, clampToWorkArea, overlaps, petSize } = require('../src/core/pet-placement');
const { DISPLAY_DEFAULTS, displaySettings, validDisplaySetting } = require('../src/core/display-settings');
const { createHomeSettings } = require('../src/main/home-settings');

const SCREENS = [{ w: 1366, h: 728 }, { w: 1707, h: 960 }, { w: 1920, h: 1040 }];
const session = (n) => ({ id: `s${String(n).padStart(2, '0')}`, state: ['waiting', 'working', 'idle'][n % 3], since: 0, lastActivity: 1000 - n });
const sessions = (count) => Array.from({ length: count }, (_, n) => session(n));
const SHAPES = ['row', 'rows', 'tower'];

test('every arrangement stays inside macOS work areas with a menu bar and a bottom or left Dock', () => {
  const displays = [
    { bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: { x: 0, y: 28, width: 1440, height: 800 } },
    { bounds: { x: -1280, y: 0, width: 1280, height: 720 }, workArea: { x: -1216, y: 24, width: 1216, height: 696 } },
  ];
  for (const { bounds, workArea } of displays) {
    for (const shape of SHAPES) {
      const { targets } = arrangePets(sessions(80), sessions(1), workArea, 'basket', undefined, 175, shape);
      const basket = targets.basket;
      const { width, height } = petSize(175);
      assert.deepEqual(basket, basketPosition(workArea, 175));
      if (workArea.y + workArea.height < bounds.y + bounds.height) {
        assert.ok(basket.y + height < bounds.y + bounds.height);
      } else {
        assert.ok(workArea.x > bounds.x);
      }
      for (const pos of Object.values(targets)) {
        assert.ok(pos.x >= workArea.x && pos.x + width <= workArea.x + workArea.width);
        assert.ok(pos.y >= workArea.y && pos.y + height <= workArea.y + workArea.height);
      }
    }
  }
});

const TOOLS = ['codex', 'openbot', 'claude-code', 'gemini'];
// mixed tools, all the same state so the tool order alone decides where they stand
const mixed = (count) => Array.from({ length: count }, (_, n) => ({ id: `m${String(n).padStart(2, '0')}`, tool: TOOLS[n % 4], state: 'working', since: 0, lastActivity: 1000 - n }));
const toolsOf = (result) => result.visible.map((s) => s.tool);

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
  assert.equal(spots[0].y, basket.y - height, 'windows stack edge to edge, no gap and no overlap');
  for (const spot of spots) assert.ok(spot.y >= area.y + area.height / 2, 'the top window never starts above the middle of the work area');
  assert.equal(Math.min(...spots.map((s) => s.y)), basket.y - 6 * height, 'seven levels fit (six at the old 76px step)');
  assert.ok(spots.some((s) => s.x < basket.x), 'the next tower starts to the left');
});

test('the top window of a tower never starts above the middle of the work area, on every screen and size', () => {
  for (const { w, h } of SCREENS) for (const scale of [100, 175]) {
    const area = { x: 0, y: 0, width: w, height: h };
    const result = arrangePets(sessions(200), [], area, 'basket', undefined, scale, 'tower');
    const top = Math.min(...result.visible.map((s) => result.targets[s.id].y));
    assert.ok(top >= area.y + area.height / 2, `${w}x${h} at ${scale}%: top window at ${top}`);
  }
});

test('a tower still rises on a short work area at a big pet size', () => {
  const area = { x: 0, y: 0, width: 911, height: 472 };
  const basket = basketPosition(area, 200);
  const tower = arrangePets(sessions(8), [], area, 'basket', undefined, 200, 'tower');
  const row = arrangePets(sessions(8), [], area, 'basket', undefined, 200, 'row');
  const spots = Object.values(tower.targets);
  assert.ok(spots.some((spot) => spot.y < basket.y), 'some pet stands above the basket row');
  assert.ok(tower.visible.length > row.visible.length, 'the 2-level minimum seats more pets than one row');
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
  assert.match(read('src/main/main.js'), /arrangePets\(.*settings\.petScale, shape, corner\)/);
  assert.match(read('src/renderer/home/home.html'), /name="arrangeShape" value="row"[\s\S]*value="rows"[\s\S]*value="tower"/);
  assert.match(read('src/renderer/home/home.js'), /change\('arrangeShape'/);
  assert.match(read('src/renderer/home/home.js'), /arrangeShape: 'row'/);
});

test('tool order: Claude Code, Codex, OpenBot, then others, in every shape', () => {
  const area = { x: 0, y: 0, width: 1707, height: 960 };
  for (const shape of SHAPES) {
    const result = arrangePets(mixed(12), [], area, 'basket', undefined, 100, shape);
    const ranks = toolsOf(result).map((t) => ['claude-code', 'codex', 'openbot'].indexOf(t)).map((r) => (r < 0 ? 3 : r));
    assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b), shape);
  }
});

test('row: the first tool stands next to the basket and order inside a tool is kept', () => {
  const area = { x: 0, y: 0, width: 1707, height: 960 };
  const result = arrangePets(mixed(8), [], area, 'basket', undefined, 100, 'row');
  const ids = result.visible.map((s) => s.id);
  assert.deepEqual(ids, ['m02', 'm06', 'm00', 'm04', 'm01', 'm05', 'm03', 'm07']);
  const xs = ids.map((id) => result.targets[id].x);
  assert.deepEqual(xs, [...xs].sort((a, b) => b - a), 'later in the order stands further left');
});

test('tower: one tower per tool; a tool taller than a tower continues in the next tower to its left', () => {
  const area = { x: 0, y: 0, width: 1707, height: 472 };
  const { height, gap } = petSize(100);
  const list = [
    ...Array.from({ length: 9 }, (_, n) => ({ id: `c${n}`, tool: 'claude-code', state: 'working', since: 0, lastActivity: 900 - n })),
    ...Array.from({ length: 2 }, (_, n) => ({ id: `x${n}`, tool: 'codex', state: 'working', since: 0, lastActivity: 500 - n })),
    { id: 'o0', tool: 'openbot', state: 'working', since: 0, lastActivity: 100 },
  ];
  const result = arrangePets(list, [], area, 'basket', undefined, 100, 'tower');
  assert.equal(result.visible.length, 12);
  const at = (id) => result.targets[id];
  const xsOf = (prefix) => [...new Set(Object.keys(result.targets).filter((id) => id.startsWith(prefix)).map((id) => at(id).x))];
  const claude = xsOf('c');
  assert.ok(claude.length >= 2, 'nine Claude Code pets need more than one tower');
  assert.ok(Math.min(...xsOf('x')) < Math.min(...claude), 'Codex stands left of every Claude Code tower');
  assert.ok(Math.min(...xsOf('o')) < Math.min(...xsOf('x')), 'OpenBot stands left of Codex');
  for (const x of [...xsOf('x'), ...xsOf('o')]) assert.ok(!claude.includes(x), 'a tower never mixes two tools');
  const spots = result.visible.map((s) => at(s.id));
  for (const [index, spot] of spots.entries()) {
    assert.deepEqual(clampToWorkArea(spot, area, 100), spot);
    assert.ok(spots.slice(index + 1).every((other) => !overlaps(spot, other, 100)));
  }
  assert.ok(height + gap > 0);
});

test('tool order never changes who goes to the basket', () => {
  for (const { w, h } of SCREENS) {
    const area = { x: 0, y: 0, width: w, height: h };
    for (const shape of ['row', 'rows']) {
      const mixedList = mixed(40);
      const plain = mixedList.map(({ tool, ...rest }) => rest);
      const a = arrangePets(mixedList, [], area, 'basket', undefined, 175, shape);
      const b = arrangePets(plain, [], area, 'basket', undefined, 175, shape);
      assert.deepEqual(a.visible.map((s) => s.id).sort(), b.visible.map((s) => s.id).sort(), shape);
      assert.equal(a.resting.length, b.resting.length);
    }
  }
});

test('mixed tools: no overlap and nothing off screen in every shape, screen and size', () => {
  for (const { w, h } of SCREENS) for (const scale of [100, 175]) for (const count of [8, 15, 25]) for (const shape of SHAPES) {
    const area = { x: 0, y: 0, width: w, height: h };
    const result = arrangePets(mixed(count), [], area, 'basket', undefined, scale, shape);
    const spots = [...result.visible.map((s) => result.targets[s.id]), result.targets.basket];
    for (const [index, spot] of spots.entries()) {
      assert.deepEqual(clampToWorkArea(spot, area, scale), spot);
      assert.ok(spots.slice(index + 1).every((other) => !overlaps(spot, other, scale)), `${shape} ${w} ${scale} ${count}`);
    }
    assert.equal(result.visible.length + result.resting.length, count);
  }
});

test('tower: other tools get their own tower each, and spare spots never send pets to the basket', () => {
  const area = { x: 0, y: 0, width: 911, height: 472 };
  const mk = (tool, n) => Array.from({ length: n }, (_, i) => ({ id: `${tool}-${i}`, tool, state: 'working', since: 0, lastActivity: 100 - i }));
  const split = arrangePets([...mk('gemini', 1), ...mk('cursor', 1)], [], area, 'basket', undefined, 100, 'tower');
  assert.notEqual(split.targets['gemini-0'].x, split.targets['cursor-0'].x, 'two other tools never share a tower');
  const list = [...mk('claude-code', 2), ...mk('codex', 3), ...mk('openbot', 3), ...mk('gemini', 3)];
  const tower = arrangePets(list, [], area, 'basket', undefined, 200, 'tower');
  const row = arrangePets(list, [], area, 'basket', undefined, 200, 'row');
  assert.ok(tower.visible.length >= row.visible.length);
  assert.equal(tower.visible.length, 11, 'free spots were left empty while pets waited in the basket');
  const spots = tower.visible.map((s) => tower.targets[s.id]);
  for (const [index, spot] of spots.entries()) assert.ok(spots.slice(index + 1).every((other) => !overlaps(spot, other, 200)));
});

test('arrangeCorner mirrors each shape across work areas and preserves the bottom-right coordinates', () => {
  const area = { x: -30, y: 25, width: 320, height: 400 };
  const list = sessions(5);
  const expected = {
    row: [[226, 349], [162, 349], [98, 349], [34, 349], [-30, 349]],
    rows: [[226, 349], [162, 349], [98, 349], [34, 349], [-30, 349], [162, 273]],
    tower: [[226, 349], [226, 281], [162, 349], [162, 281], [98, 349], [98, 281]],
  };
  for (const shape of SHAPES) {
    const result = arrangePets(list, [], area, 'basket', undefined, 100, shape, 'bottom-right');
    assert.deepEqual([result.targets.basket, ...result.visible.map(({ id }) => result.targets[id])]
      .map(({ x, y }) => [x, y]), expected[shape]);
  }
  const areas = [...SCREENS.map(({ w, h }) => ({ x: 0, y: 48, width: w, height: h })),
    { x: -1216, y: -696, width: 1216, height: 672 }];
  for (const workArea of areas) for (const scale of [75, 100, 125, 150, 175, 200]) for (const shape of SHAPES) {
    const pets = mixed(90);
    const baseline = arrangePets(pets, [], workArea, 'basket', undefined, scale, shape);
    const { width, height, gap } = petSize(scale);
    for (const corner of ['bottom-right', 'bottom-left', 'top-right', 'top-left']) {
      const left = corner.endsWith('left'), top = corner.startsWith('top');
      const actual = arrangePets(pets, [], workArea, 'basket', undefined, scale, shape, corner);
      assert.deepEqual(actual.visible, baseline.visible);
      assert.deepEqual(actual.resting, baseline.resting);
      assert.deepEqual(actual.targets.basket, {
        x: workArea.x + (left ? gap : workArea.width - width - gap),
        y: workArea.y + (top ? gap : workArea.height - height - gap),
      }, corner);
      assert.deepEqual(basketPosition(workArea, scale, corner), actual.targets.basket);
      const spots = Object.entries(actual.targets);
      for (const [i, [id, spot]] of spots.entries()) {
        const original = baseline.targets[id];
        assert.deepEqual(spot, {
          x: left ? 2 * workArea.x + workArea.width - width - original.x : original.x,
          y: top ? 2 * workArea.y + workArea.height - height - original.y : original.y,
        });
        assert.deepEqual(clampToWorkArea(spot, workArea, scale), spot);
        assert.ok(spots.slice(i + 1).every(([, other]) => !overlaps(spot, other, scale)));
        if (shape === 'tower') assert.ok(top
          ? spot.y + height <= workArea.y + workArea.height / 2
          : spot.y >= workArea.y + workArea.height / 2);
      }
    }
    assert.deepEqual(arrangePets(pets, [], workArea, 'basket', undefined, scale, shape, 'center'), baseline);
  }
});

test('the home screen offers the four arrange corners and resets to bottom-right', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  const html = read('src/renderer/home/home.html');
  for (const v of ['top-left', 'top-right', 'bottom-left', 'bottom-right']) assert.match(html, new RegExp(`name="arrangeCorner" value="${v}"`), v);
  assert.match(html, /<b id="l-arrangeCorner">정렬 위치<\/b>/);
  const js = read('src/renderer/home/home.js');
  assert.match(js, /change\('arrangeCorner'/);
  assert.match(js, /arrangeCorner: 'bottom-right'/);
  assert.match(js, /name="arrangeCorner"[\s\S]*r\.value === v\.arrangeCorner/);
});

test('the home settings save arrangeCorner, refuse bad values and reset it', () => {
  const settings = { ...DISPLAY_DEFAULTS, providers: {}, animals: {} };
  const saved = [];
  const update = createHomeSettings({ settings, providerIds: [], hookProviders: {}, saveSettings: (s) => { saved.push(s); return true; }, refresh() {} });
  assert.ok(update('arrangeCorner', 'middle'));
  assert.equal(saved.length, 0);
  assert.equal(update('arrangeCorner', 'top-left'), null);
  assert.equal(settings.arrangeCorner, 'top-left');
  assert.equal(update('resetSettings', true), null);
  assert.equal(settings.arrangeCorner, 'bottom-right');
});

test('home texts name the chosen corner instead of a fixed bottom-right', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/home/home.html'), 'utf8');
  assert.doesNotMatch(html, /오른쪽 아래/);
  assert.match(html, /id="d-pos"[^>]*>[^<]*정렬 위치/);
  assert.match(html, /id="rd-body"[\s\S]*정렬 모양·정렬 위치/);
});
