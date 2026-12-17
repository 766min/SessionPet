const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { dirname } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { DISPLAY_DEFAULTS, displaySettings, validDisplaySetting } = require('../src/core/display-settings');
const { createHomeSettings } = require('../src/main/home-settings');
const {
  PET_WIDTH, PET_HEIGHT, ROW_STEP, petSize, rescaleAtFeet, basketPosition, clampToWorkArea, overlaps, arrangePets,
} = require('../src/core/pet-placement');

const area = { x: 0, y: 0, width: 1280, height: 800 };

// Runs main.js with a fake screen and fake windows that remember their bounds and messages.
function loadMain(savedPositions = {}, savedSettings = {}) {
  const files = new Map(Object.entries({ 'positions.json': savedPositions, 'settings.json': savedSettings }));
  const timers = [];
  const clock = { now: Date.now() };
  const flush = () => { while (timers.length) { clock.now += 16; timers.shift()(); } };
  const filename = require.resolve('../src/main/main.js');
  const requireMain = createRequire(filename);
  const display = { workArea: area };
  const electron = {
    app: { requestSingleInstanceLock: () => false, quit() {}, on() {}, getPath: () => '.', getVersion: () => 'test' },
    ipcMain: Object.assign(new EventEmitter(), { handle() {} }),
    screen: Object.assign(new EventEmitter(), { getPrimaryDisplay: () => display, getDisplayNearestPoint: () => display }),
    BrowserWindow: class {
      bounds = null;
      sent = [];
      events = new EventEmitter();
      on(event, handler) { this.events.on(event, handler); return this; }
      webContents = Object.assign(new EventEmitter(), { send: (channel, data) => this.sent.push({ channel, data }) });
      constructor(options) { this.bounds = { x: 0, y: 0, width: options.width, height: options.height }; }
      setBounds(b) { this.bounds = { ...b }; }
      setAlwaysOnTop() {}
      setVisibleOnAllWorkspaces() {}
      setIgnoreMouseEvents() {}
      showInactive() {}
      loadFile() {}
      isDestroyed() { return false; }
      destroy() {}
    },
  };
  const main = runInNewContext(readFileSync(filename, 'utf8') + `
    restoreSettings();
    settings.animals.openbot = 'chick';
    connectMessages();
    ({ refreshPets, pets, settings, homeState, layout });
  `, {
    Date: class extends Date { static now() { return clock.now; } },
    setTimeout: (fn) => timers.push(fn), __dirname: dirname(filename), process: { argv: [], env: {} },
    require: (id) => {
      if (id === 'node:perf_hooks') return { performance: { now: () => clock.now } };
      if (id === 'electron') return electron;
      if (id === 'fs') return {
        writeFileSync: (name, json) => files.set(name, JSON.parse(json)),
        renameSync: (source, dest) => { files.set(dest, files.get(source)); files.delete(source); },
        readFileSync: (name) => JSON.stringify(files.get(name)),
        existsSync: () => true,
      };
      if (id === '../providers') return { readDesktopSessions: () => [], readPlanLimits: () => ({}) };
      if (id === '../providers/hooks/reader') return { cleanHookLogs() {} };
      if (id === '../providers/hooks/setup') return { ...requireMain(id), hookEnabled: () => false, hookPromptsEnabled: () => false };
      return requireMain(id);
    },
  }, { filename });
  return { ...main, files, flush, clock };
}

const sessionsOf = (ids, now) => ids.map((id) => ({ id, state: 'working', since: now, tool: 'openbot' }));

function start(positions, savedSettings, ids = ['a', 'b']) {
  const main = loadMain(positions, savedSettings);
  const list = sessionsOf(ids, main.clock.now);
  main.refreshPets(() => list);
  for (const pet of main.pets.values()) pet.win.webContents.emit('did-finish-load');
  main.flush();
  return { main, list, refresh: () => { main.refreshPets(() => list); main.flush(); } };
}

test('100% is exactly today\'s window, gap, row step, basket spot and clamping', () => {
  assert.deepEqual(petSize(100), { width: PET_WIDTH, height: PET_HEIGHT, gap: 8, step: ROW_STEP });
  assert.deepEqual(petSize(), petSize(100));
  assert.deepEqual(basketPosition(area), basketPosition(area, 100));
  assert.deepEqual(clampToWorkArea({ x: 5000, y: 5000 }, area), { x: 1280 - 56, y: 800 - 68 });
  assert.equal(overlaps({ x: 0, y: 0 }, { x: 55, y: 67 }), true);
  assert.equal(overlaps({ x: 0, y: 0 }, { x: 56, y: 0 }), false);
});

test('75% and 200% resize the window, the basket spot, the row and the clamping', () => {
  assert.deepEqual(petSize(75), { width: 42, height: 51, gap: 6, step: 48 });
  assert.deepEqual(petSize(200), { width: 112, height: 136, gap: 16, step: 128 });
  assert.deepEqual(basketPosition(area, 75), { x: 1280 - 42 - 6, y: 800 - 51 - 6 });
  assert.deepEqual(basketPosition(area, 200), { x: 1280 - 112 - 16, y: 800 - 136 - 16 });
  assert.deepEqual(clampToWorkArea({ x: 5000, y: 5000 }, area, 200), { x: 1280 - 112, y: 800 - 136 });
  const row = { x: 0, y: 0, width: 520, height: 200 };
  const sessions = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10'].map((id, i) => ({ id, state: 'working', since: 0, lastActivity: 100 - i }));
  for (const [scale, capacity] of [[100, 7], [75, 9], [200, 3]]) {
    const { step } = petSize(scale);
    const basket = basketPosition(row, scale);
    assert.equal(Math.floor(basket.x / step), capacity);
    const arranged = arrangePets(sessions, [], row, 'basket', undefined, scale);
    assert.equal(arranged.visible.length, capacity);
    assert.equal(arranged.resting.length, sessions.length - capacity);
    assert.deepEqual(arranged.targets.basket, basket);
    assert.equal(arranged.targets.s1.x, basket.x - step);
    for (const spot of Object.values(arranged.targets)) assert.deepEqual(clampToWorkArea(spot, row, scale), spot);
  }
});

test('arranging at 100% gives the same row with or without the size argument', () => {
  const sessions = ['a', 'b', 'c'].map((id, i) => ({ id, state: 'working', since: 0, lastActivity: i }));
  assert.deepEqual(arrangePets(sessions, [], area, 'basket', 'b'), arrangePets(sessions, [], area, 'basket', 'b', 100));
});

test('rescaling keeps the feet (bottom center) in place', () => {
  const feet = (pos, scale) => ({ x: pos.x + petSize(scale).width / 2, y: pos.y + petSize(scale).height });
  for (const [from, to] of [[100, 200], [100, 75], [200, 75], [125, 175], [75, 100]]) {
    const pos = { x: 500, y: 400 };
    assert.deepEqual(feet(rescaleAtFeet(pos, from, to), to), feet(pos, from), `${from} -> ${to}`);
  }
  assert.deepEqual(rescaleAtFeet({ x: 500, y: 400 }, 100, 100), { x: 500, y: 400 });
});

test('petScale accepts 75 to 200 in steps of 25 and nothing else', () => {
  assert.equal(DISPLAY_DEFAULTS.petScale, 100);
  for (const ok of [75, 100, 125, 150, 175, 200]) assert.equal(validDisplaySetting('petScale', ok), true, String(ok));
  for (const bad of [50, 74, 80, 210, 225, 100.5, '100', 'big', null, NaN, undefined, true]) {
    assert.equal(validDisplaySetting('petScale', bad), false, String(bad));
  }
  assert.equal(displaySettings({ petScale: 210 }).petScale, 100);
  assert.equal(displaySettings({ petScale: 150 }).petScale, 150);
  assert.equal(displaySettings({}).petScale, 100);
});

test('Home saves a valid size, rejects a bad one, and reset goes back to 100%', () => {
  const settings = { ...DISPLAY_DEFAULTS, providers: {}, animals: {} };
  const saved = [];
  const update = createHomeSettings({
    settings, providerIds: [], hookProviders: {}, saveSettings: (data) => { saved.push(data); return true; }, refresh() {},
  });
  assert.equal(update('petScale', 150), null);
  assert.equal(settings.petScale, 150);
  assert.equal(saved.at(-1).petScale, 150);
  for (const bad of [50, 210, 'big', 130]) assert.ok(update('petScale', bad), String(bad));
  assert.equal(settings.petScale, 150);
  assert.equal(saved.length, 1);
  update('resetSettings', true);
  assert.equal(settings.petScale, 100);
  assert.equal(saved.at(-1).petScale, 100);
});

test('a size left out of or broken in settings.json becomes 100%', () => {
  assert.equal(loadMain({}, {}).settings.petScale, 100);
  assert.equal(loadMain({}, { petScale: 999 }).settings.petScale, 100);
  assert.equal(loadMain({}, { petScale: 175 }).settings.petScale, 175);
});

test('the pet window, the layout message and the appearance message follow the size', () => {
  for (const scale of [75, 100, 200]) {
    const { main } = start({ a: { x: 600, y: 300 } }, { petScale: scale }, ['a']);
    const pet = main.pets.get('a');
    const size = petSize(scale);
    assert.equal(pet.win.bounds.width, size.width);
    assert.equal(pet.win.bounds.height, size.height);
    const layout = pet.win.sent.filter((m) => m.channel === 'layout').at(-1).data;
    assert.equal(layout.CAT_W, size.width);
    assert.equal(layout.CAT_H, size.height);
    assert.equal(pet.win.sent.filter((m) => m.channel === 'pet:settings').at(-1).data.petScale, scale);
  }
});

test('changing the size in free placement keeps the feet, stays on screen, and is saved', () => {
  const { main, refresh } = start({ a: { x: 400, y: 300 }, b: { x: 1224, y: 100 } }, {});
  const a = main.pets.get('a'), b = main.pets.get('b');
  main.settings.petScale = 200;
  refresh();
  assert.deepEqual(a.win.bounds, { x: 400 + 28 - 56, y: 300 + 68 - 136, width: 112, height: 136 });
  assert.deepEqual({ ...a.pos }, { x: 372, y: 232 });
  // b would have run off the right edge: it is pulled in, with its feet kept at the same height
  assert.deepEqual({ ...b.pos }, { x: 1280 - 112, y: 100 + 68 - 136 });
  assert.equal(b.win.bounds.x + b.win.bounds.width <= area.width, true);
  assert.deepEqual(main.files.get('positions.json').a, { x: 372, y: 232, animal: 'chick', palette: a.palette });
  assert.deepEqual({ ...main.files.get('positions.json').b }, { x: 1168, y: 32, animal: 'chick', palette: b.palette });
  // back to 100%: pets that were not pushed by the screen edge return to the same spot
  main.settings.petScale = 100;
  refresh();
  assert.deepEqual({ ...a.pos }, { x: 400, y: 300 });
  assert.deepEqual(a.win.bounds, { x: 400, y: 300, width: 56, height: 68 });
});

test('a pet already at the top or left edge is pulled back inside when it grows or shrinks', () => {
  const { main, refresh } = start({ a: { x: 0, y: 0 }, b: { x: 600, y: 0 } }, { petScale: 75 });
  main.settings.petScale = 200;
  refresh();
  for (const pet of main.pets.values()) assert.deepEqual(clampToWorkArea(pet.pos, area, 200), { ...pet.pos });
  assert.equal(main.pets.get('a').pos.x, 0);
  assert.equal(main.pets.get('a').pos.y, 0);
});

test('arrange mode re-lays the row at the new size and shrinks the capacity', () => {
  const ids = Array.from({ length: 30 }, (_, i) => `p${String(i).padStart(2, '0')}`);
  const { main, refresh } = start({}, { arrangeMode: true }, ids);
  const visibleCount = () => [...main.pets.keys()].filter((id) => id !== 'resting-basket').length;
  assert.equal(visibleCount(), Math.floor(basketPosition(area).x / ROW_STEP));
  main.settings.petScale = 200;
  refresh();
  const size = petSize(200);
  const basket = main.pets.get('resting-basket');
  assert.deepEqual({ ...basket.pos }, basketPosition(area, 200));
  assert.equal(visibleCount(), Math.floor(basketPosition(area, 200).x / size.step));
  for (const pet of main.pets.values()) {
    assert.equal(pet.win.bounds.width, size.width);
    assert.equal(pet.win.bounds.height, size.height);
    assert.equal(pet.pos.y, basket.pos.y);
  }
  const xs = [...main.pets.values()].filter((pet) => pet !== basket).map((pet) => pet.pos.x).sort((x, y) => y - x);
  assert.equal(xs[0], basket.pos.x - size.step);
  xs.slice(1).forEach((x, i) => assert.equal(xs[i] - x, size.step));
  main.settings.petScale = 75;
  refresh();
  assert.equal(visibleCount(), Math.floor(basketPosition(area, 75).x / petSize(75).step));
});

test('an open bubble window grows with the pet so the bubble keeps its room', () => {
  for (const [scale, height] of [[75, 460], [100, 460], [150, 494], [200, 528]]) {
    const { main } = start({ a: { x: 600, y: 500 } }, { petScale: scale }, ['a']);
    const pet = main.pets.get('a');
    const size = petSize(scale);
    pet.open = true;
    main.layout(pet);
    assert.equal(pet.win.bounds.height, height, `window height at ${scale}%`);
    assert.equal(pet.win.bounds.width, 340);
    const sent = pet.win.sent.filter((m) => m.channel === 'layout').at(-1).data;
    assert.equal(sent.H, height);
    assert.equal(sent.CAT_W, size.width);
    assert.equal(sent.CAT_H, size.height);
    // the pet sits at the bottom of the window (bubble above), same room above the pet as at 100%
    assert.equal(sent.catTop + size.height, height);
    assert.equal(sent.catTop, Math.max(460 - 68, height - size.height));
  }
});

test('growing the pet while its bubble is open keeps the bubble window around the new feet', () => {
  const { main, refresh } = start({ a: { x: 600, y: 500 } }, {}, ['a']);
  const pet = main.pets.get('a');
  pet.open = true;
  main.layout(pet);
  main.settings.petScale = 200;
  refresh();
  assert.equal(pet.open, true);
  assert.equal(pet.win.bounds.height, 528);
  assert.deepEqual({ ...pet.pos }, { x: 572, y: 432 });
});

test('a pet standing in a stand-in spot keeps its saved spot (rescaled) instead of saving the stand-in', () => {
  // its saved spot is on a display that is not connected
  const { main, refresh } = start({ a: { x: -400, y: 400 }, b: { x: 600, y: 300 } }, {});
  const a = main.pets.get('a');
  assert.notDeepEqual({ ...a.pos }, { x: -400, y: 400 });
  assert.deepEqual({ x: main.files.get('positions.json').a.x, y: main.files.get('positions.json').a.y }, { x: -400, y: 400 });
  main.settings.petScale = 200;
  refresh();
  assert.deepEqual({ ...main.files.get('positions.json').a, animal: undefined, palette: undefined },
    { x: -400 + 28 - 56, y: 400 + 68 - 136, animal: undefined, palette: undefined });
  // the pet that was on screen is saved at its new spot as usual
  assert.deepEqual({ ...main.files.get('positions.json').b }, { x: 572, y: 232, animal: 'chick', palette: main.pets.get('b').palette });
  // the stand-in window itself is still on screen and the right size
  assert.deepEqual(clampToWorkArea(a.pos, area, 200), { ...a.pos });
  assert.equal(a.win.bounds.width, 112);
});
