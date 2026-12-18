const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { dirname } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { DISPLAY_DEFAULTS, displaySettings, validReferenceDisplay } = require('../src/core/display-settings');
const { orderDisplays, nextDisplay, mapToArea, referenceOf, resolveReference } = require('../src/core/display-order');
const { petSize, clampToWorkArea } = require('../src/core/pet-placement');

const rect = (x, y, width, height) => ({ x, y, width, height });
// work area is a little smaller than the screen (taskbar at the bottom)
const display = (id, x, y, width, height) => ({ id, bounds: rect(x, y, width, height), workArea: rect(x, y, width, height - 40) });
const left = display(7, -1920, 100, 1920, 1080);
const main = display(1, 0, 0, 1280, 800);
const right = display(4, 1280, 0, 1920, 1080);

test('displays are ordered left to right, and the upper one first when the left edge is the same', () => {
  assert.deepEqual(orderDisplays([right, main, left]).map((d) => d.id), [7, 1, 4]);
  const upper = display(5, 0, -800, 1280, 800), lower = display(2, 0, 0, 1280, 800);
  assert.deepEqual(orderDisplays([lower, upper]).map((d) => d.id), [5, 2]);
  // the system's own list order does not matter
  assert.deepEqual(orderDisplays([left, right, main]).map((d) => d.id), orderDisplays([main, left, right]).map((d) => d.id));
});

test('F8 order wraps from the last display back to the first', () => {
  const all = [right, main, left];
  assert.equal(nextDisplay(all, left).id, 1);
  assert.equal(nextDisplay(all, main).id, 4);
  assert.equal(nextDisplay(all, right).id, 7);
  assert.equal(nextDisplay([main, right], right).id, 1);
  assert.equal(nextDisplay([main, right], main).id, 4);
});

test('one display has nowhere to go, and an unknown current display starts at the first', () => {
  assert.equal(nextDisplay([main], main).id, 1);
  assert.equal(nextDisplay([], main), null);
  assert.equal(nextDisplay([right, main, left], { id: 99 }).id, 7);
});

test('a spot keeps its relative place on the next screen, even with another size', () => {
  const size = petSize(100);
  const from = main.workArea, to = right.workArea;
  const bottomRight = { x: from.x + from.width - size.width, y: from.y + from.height - size.height };
  assert.deepEqual(mapToArea(bottomRight, from, to, 100), { x: to.x + to.width - size.width, y: to.y + to.height - size.height });
  assert.deepEqual(mapToArea({ x: from.x, y: from.y }, from, to, 100), { x: to.x, y: to.y });
  const middle = mapToArea({ x: Math.round((from.width - size.width) / 2), y: Math.round((from.height - size.height) / 2) }, from, to, 100);
  assert.ok(Math.abs(middle.x - (to.x + (to.width - size.width) / 2)) <= 1);
  assert.ok(Math.abs(middle.y - (to.y + (to.height - size.height) / 2)) <= 1);
});

test('a spot from outside every screen is pulled onto the new one, and 75% and 200% fit', () => {
  for (const scale of [75, 100, 200]) {
    for (const spot of [{ x: -5000, y: -5000 }, { x: 9000, y: 9000 }, { x: 600, y: 400 }]) {
      const mapped = mapToArea(spot, main.workArea, left.workArea, scale);
      assert.deepEqual(clampToWorkArea(mapped, left.workArea, scale), mapped);
    }
  }
  const size = petSize(200);
  const corner = mapToArea({ x: 1280, y: 760 }, main.workArea, right.workArea, 200);
  assert.deepEqual(corner, { x: right.workArea.x + right.workArea.width - size.width, y: right.workArea.y + right.workArea.height - size.height });
});

test('the saved display is found by id, then by screen rectangle; otherwise the primary display is used', () => {
  const saved = referenceOf(right);
  assert.deepEqual(saved, { id: 4, x: 1280, y: 0, width: 1920, height: 1080 });
  assert.equal(resolveReference([main, right], saved, main), right);
  // the system gave the same screen a new id
  const renumbered = { ...right, id: 44 };
  assert.equal(resolveReference([main, renumbered], saved, main), renumbered);
  // unplugged: primary; plugged in again: back
  assert.equal(resolveReference([main], saved, main), main);
  assert.equal(resolveReference([main, right], saved, main), right);
  for (const bad of [null, undefined, {}, { id: 'x' }, { ...saved, width: 0 }, { ...saved, x: 1.5 }, 'right']) {
    assert.equal(resolveReference([main, right], bad, main), main);
  }
});

test('the reference display is stored but is not a display setting, so it is not part of reset', () => {
  assert.equal(validReferenceDisplay(referenceOf(right)), true);
  assert.equal(validReferenceDisplay({ id: 1, x: 0, y: 0, width: 10 }), false);
  assert.equal('referenceDisplay' in DISPLAY_DEFAULTS, false);
  assert.equal('referenceDisplay' in displaySettings({ referenceDisplay: referenceOf(right) }), false);
});

// ---- main.js with several displays ----

const files = (initial) => new Map(Object.entries(initial));

function loadMain({ displays = [main, right], positions = {}, settings = {} } = {}) {
  const store = files({ 'positions.json': positions, 'settings.json': settings });
  const timers = [];
  const clock = { now: Date.now() };
  const flush = () => { while (timers.length) { clock.now += 16; timers.shift()(); } };
  const filename = require.resolve('../src/main/main.js');
  const requireMain = createRequire(filename);
  const state = { displays: [...displays], primary: displays[0] };
  const handlers = new Map();
  const live = { list: [] };   // what the real tick() reads
  const distance = (d, p) => {
    const w = d.workArea;
    return Math.hypot(Math.max(w.x - p.x, 0, p.x - (w.x + w.width)), Math.max(w.y - p.y, 0, p.y - (w.y + w.height)));
  };
  let nextId = 1;
  const electron = {
    app: { requestSingleInstanceLock: () => false, quit() {}, on() {}, getPath: () => '.', getVersion: () => 'test' },
    ipcMain: Object.assign(new EventEmitter(), { handle: (name, fn) => handlers.set(name, fn) }),
    screen: Object.assign(new EventEmitter(), {
      getPrimaryDisplay: () => state.primary,
      getAllDisplays: () => state.displays,
      getDisplayNearestPoint: (p) => [...state.displays].sort((a, b) => distance(a, p) - distance(b, p))[0],
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    }),
    BrowserWindow: class {
      bounds = null;
      sent = [];
      ignoring = false;
      events = new EventEmitter();
      on(event, handler) { this.events.on(event, handler); return this; }
      webContents = Object.assign(new EventEmitter(), { id: nextId++, send: (channel, data) => this.sent.push({ channel, data }) });
      constructor(options) { this.bounds = { x: 0, y: 0, width: options.width, height: options.height }; }
      setBounds(b) { this.bounds = { ...b }; }
      setAlwaysOnTop() {}
      setVisibleOnAllWorkspaces() {}
      setIgnoreMouseEvents(value) { this.ignoring = value; }
      // every call that could take or drop keyboard focus is counted (see the arrange-mode F8 test)
      focusCalls = [];
      showInactive() { this.focusCalls.push('showInactive'); }
      show() { this.focusCalls.push('show'); }
      hide() { this.focusCalls.push('hide'); }
      focus() { this.focusCalls.push('focus'); }
      blur() { this.focusCalls.push('blur'); }
      moveTop() {}
      loadFile() {}
      isDestroyed() { return false; }
      destroy() { this.focusCalls.push('destroy'); }
    },
  };
  const api = runInNewContext(readFileSync(filename, 'utf8') + `
    restoreSettings();
    settings.animals.openbot = 'chick';
    connectMessages();
    ({ refreshPets, pets, settings, tick: () => tick(), arranged: () => appliedArrangeMode });
  `, {
    Date: class extends Date { static now() { return clock.now; } },
    setTimeout: (fn) => timers.push(fn), __dirname: dirname(filename), process: { argv: [], env: {} },
    require: (id) => {
      if (id === 'node:perf_hooks') return { performance: { now: () => clock.now } };
      if (id === 'electron') return electron;
      if (id === 'fs') return {
        writeFileSync: (name, json) => store.set(name, JSON.parse(json)),
        renameSync: (source, dest) => { store.set(dest, store.get(source)); store.delete(source); },
        readFileSync: (name) => JSON.stringify(store.get(name)),
        existsSync: () => true,
      };
      if (id === '../providers') return { readDesktopSessions: () => live.list, readPlanLimits: () => ({}) };
      if (id === '../providers/hooks/reader') return { cleanHookLogs() {} };
      if (id === '../providers/hooks/setup') return { ...requireMain(id), hookEnabled: () => false, hookPromptsEnabled: () => false };
      return requireMain(id);
    },
  }, { filename });
  return { ...api, files: store, flush, clock, electron, state, handlers, live };
}

// working sessions plus, when asked, one resting session so that the basket exists
function start(options, ids = ['a', 'b'], resting = false) {
  const env = loadMain(options);
  const list = ids.map((id) => ({ id, state: 'working', since: env.clock.now, tool: 'openbot' }));
  if (resting) list.push({ id: 'z', state: 'idle', since: env.clock.now - 60 * 60 * 1000, tool: 'openbot' });
  env.live.list = list;
  const refresh = () => { env.refreshPets(() => list); env.flush(); };
  refresh();
  for (const pet of env.pets.values()) pet.win.webContents.emit('did-finish-load');
  env.flush();
  return { env, refresh };
}

const f8 = (env, id, extra = {}) => {
  let prevented = false;
  env.pets.get(id).win.webContents.emit('before-input-event', { preventDefault() { prevented = true; } },
    { type: 'keyDown', key: 'F8', isAutoRepeat: false, shift: false, control: false, alt: false, meta: false, ...extra });
  env.flush();
  return prevented;
};
const at = (env, id) => ({ x: env.pets.get(id).win.bounds.x, y: env.pets.get(id).win.bounds.y });
const inside = (pos, d, scale = 100) => {
  const { width, height } = petSize(scale), w = d.workArea;
  return pos.x >= w.x && pos.y >= w.y && pos.x + width <= w.x + w.width && pos.y + height <= w.y + w.height;
};

test('F8 on a pet moves every pet and the basket to the next display and keeps their relative places', () => {
  const positions = {
    a: { x: 640, y: 380, animal: 'chick', palette: 'default' },
    b: { x: 100, y: 100, animal: 'chick', palette: 'default' },
    'resting-basket': { x: 1100, y: 600, animal: 'basket', palette: 'default' },
  };
  const { env } = start({ positions }, ['a', 'b'], true);
  const before = { a: at(env, 'a'), b: at(env, 'b'), basket: at(env, 'resting-basket') };
  assert.deepEqual(before.a, { x: 640, y: 380 });
  assert.equal(f8(env, 'a'), true, 'F8 is consumed by the pet window');
  const next = { a: at(env, 'a'), b: at(env, 'b'), basket: at(env, 'resting-basket') };
  for (const spot of Object.values(next)) assert.equal(inside(spot, right), true);
  for (const [name, from] of [['a', before.a], ['b', before.b], ['basket', before.basket]]) {
    const expected = mapToArea(from, main.workArea, right.workArea, 100);
    assert.deepEqual(next[name], expected, name);
  }
  // the new places are saved, together with the animal and color they had
  const saved = env.files.get('positions.json');
  assert.deepEqual({ x: saved.a.x, y: saved.a.y }, next.a);
  assert.deepEqual({ x: saved.b.x, y: saved.b.y }, next.b);
  assert.deepEqual({ x: saved['resting-basket'].x, y: saved['resting-basket'].y }, next.basket);
  assert.equal(saved.a.animal, 'chick');
  assert.deepEqual(env.files.get('settings.json').referenceDisplay, referenceOf(right));
});

test('F8 keeps cycling and wraps: two displays go back and forth, three go left, middle, right, left', () => {
  const two = start({ positions: { a: { x: 300, y: 300 }, b: { x: 600, y: 300 } } });
  assert.equal(inside(at(two.env, 'a'), main), true);
  f8(two.env, 'a'); assert.equal(inside(at(two.env, 'a'), right), true);
  f8(two.env, 'a'); assert.equal(inside(at(two.env, 'a'), main), true);
  f8(two.env, 'a'); assert.equal(inside(at(two.env, 'a'), right), true);

  const three = start({ displays: [main, left, right], positions: { a: { x: 300, y: 300 }, b: { x: 600, y: 300 } } });
  const order = [];
  for (let i = 0; i < 4; i += 1) {
    f8(three.env, 'a');
    order.push([left, main, right].find((d) => inside(at(three.env, 'a'), d)).id);
  }
  // the press started on the middle display (main): right, left, middle, right
  assert.deepEqual(order, [4, 7, 1, 4]);
});

test('with one display F8 does nothing and saves nothing', () => {
  const { env } = start({ displays: [main], positions: { a: { x: 300, y: 300 }, b: { x: 600, y: 300 } } });
  const writes = [];
  const set = env.files.set.bind(env.files);
  env.files.set = (...args) => { writes.push(args[0]); return set(...args); };
  const before = at(env, 'a');
  f8(env, 'a');
  assert.deepEqual(at(env, 'a'), before);
  assert.deepEqual(writes, []);
  assert.equal(env.settings.referenceDisplay, undefined);
});

test('F8 is ignored for other keys, with a modifier, held down, or while a pet is being dragged', () => {
  const { env } = start({ positions: { a: { x: 300, y: 300 }, b: { x: 600, y: 300 } } });
  const before = at(env, 'a');
  assert.equal(f8(env, 'a', { key: 'F7' }), false);
  assert.equal(f8(env, 'a', { type: 'keyUp' }), false);
  assert.equal(f8(env, 'a', { isAutoRepeat: true }), false);
  for (const modifier of ['shift', 'control', 'alt', 'meta']) assert.equal(f8(env, 'a', { [modifier]: true }), false, modifier);
  assert.deepEqual(at(env, 'a'), before);
  // a drag starts: F8 waits until it ends
  const pet = env.pets.get('a');
  env.electron.ipcMain.emit('drag-start', { sender: { id: pet.win.webContents.id } }, { x: 10, y: 10 });
  f8(env, 'b');
  assert.deepEqual(at(env, 'a'), before);
  assert.equal(env.settings.referenceDisplay, undefined);
  env.electron.ipcMain.emit('drag-end', { sender: { id: pet.win.webContents.id } }, false);
  f8(env, 'b');
  assert.equal(inside(at(env, 'a'), right), true);
});

test('an open speech bubble is closed when the pet moves', () => {
  const { env } = start({ positions: { a: { x: 300, y: 300 }, b: { x: 600, y: 300 } } });
  const pet = env.pets.get('a');
  env.electron.ipcMain.emit('set-open', { sender: { id: pet.win.webContents.id } }, true);
  assert.equal(pet.open, true);
  assert.ok(pet.win.bounds.width > 56);
  f8(env, 'a');
  assert.equal(pet.open, false);
  assert.equal(pet.win.ignoring, false);
  assert.deepEqual({ w: pet.win.bounds.width, h: pet.win.bounds.height }, { w: 56, h: 68 });
  const layouts = pet.win.sent.filter((m) => m.channel === 'layout');
  assert.equal(layouts.at(-1).data.open, false);
});

test('the size setting is respected: at 200% a pet from a corner stays inside the new display', () => {
  const { env } = start({ settings: { petScale: 200 }, positions: { a: { x: 1280 - 112, y: 760 - 136 }, b: { x: 0, y: 0 } } });
  f8(env, 'a');
  assert.equal(inside(at(env, 'a'), right, 200), true);
  assert.equal(inside(at(env, 'b'), right, 200), true);
  assert.deepEqual(at(env, 'a'), { x: right.workArea.x + right.workArea.width - 112, y: right.workArea.y + right.workArea.height - 136 });
});

test('arrange mode: the row stands along the bottom of the new display and free spots move with it', () => {
  const positions = { a: { x: 200, y: 200, animal: 'chick' }, b: { x: 400, y: 200, animal: 'chick' } };
  const { env, refresh } = start({ settings: { arrangeMode: true }, positions }, ['a', 'b'], true);
  const row = () => ['a', 'b', 'resting-basket'].map((id) => at(env, id));
  for (const spot of row()) assert.equal(inside(spot, main), true);
  assert.equal(env.arranged(), true);
  f8(env, 'a');
  refresh();
  const after = row();
  for (const spot of after) {
    assert.equal(inside(spot, right), true);
    assert.equal(spot.y, after[2].y, 'one line');
  }
  assert.equal(after[2].y, right.workArea.y + right.workArea.height - 68 - 8);
  assert.equal(after[2].x, right.workArea.x + right.workArea.width - 56 - 8);
  assert.equal(after[0].x, after[2].x - 64);
  assert.equal(after[1].x, after[2].x - 128);
  // the free-placement spots moved too: switching arrange mode off keeps everyone on the new display
  const saved = env.files.get('positions.json');
  for (const id of ['a', 'b']) assert.equal(inside(saved[id], right), true, id);
  env.settings.arrangeMode = false;
  refresh();
  for (const id of ['a', 'b']) assert.equal(inside(at(env, id), right), true, `${id} stays after arrange mode is turned off`);
  assert.deepEqual(env.files.get('settings.json').referenceDisplay, referenceOf(right));
});

test('arrange mode keeps cycling: a second F8 sends the row on to the next display', () => {
  const { env, refresh } = start({ displays: [main, left, right], settings: { arrangeMode: true } });
  const ids = ['a', 'b', 'resting-basket'].filter((id) => env.pets.has(id));
  const where = () => [left, main, right].find((d) => ids.every((id) => inside(at(env, id), d))).id;
  assert.equal(where(), 1);
  const seen = [];
  for (let i = 0; i < 3; i += 1) { f8(env, 'a'); refresh(); seen.push(where()); }
  assert.deepEqual(seen, [4, 7, 1]);
});

test('arrange mode: repeated F8 keeps the pressed window alive and never takes or drops focus itself', () => {
  const { env, refresh } = start({ displays: [main, left, right], settings: { arrangeMode: true } });
  const pressed = env.pets.get('a');
  const win = pressed.win;
  const before = [...win.focusCalls];
  for (let i = 0; i < 3; i += 1) { f8(env, 'a'); refresh(); }
  assert.equal(env.pets.get('a'), pressed, 'the same pet object stays');
  assert.equal(env.pets.get('a').win, win, 'the window is not recreated');
  assert.deepEqual([...win.focusCalls], before, 'no show, hide, focus, blur or destroy call after the first showInactive');
});

test('a missing reference display falls back to the primary display and comes back when it is plugged in', () => {
  const saved = referenceOf(right);
  const { env, refresh } = start({ settings: { arrangeMode: true, referenceDisplay: saved } }, ['a', 'b'], true);
  // the saved display is connected: the row stands there
  assert.equal(inside(at(env, 'resting-basket'), right), true);
  // it is unplugged
  env.state.displays = [main];
  env.electron.screen.emit('display-removed');
  env.flush();
  refresh();
  assert.equal(inside(at(env, 'resting-basket'), main), true);
  assert.deepEqual({ ...env.settings.referenceDisplay }, saved, 'the saved display is not forgotten');
  // plugged in again
  env.state.displays = [main, right];
  env.electron.screen.emit('display-added');
  env.flush();
  refresh();
  assert.equal(inside(at(env, 'resting-basket'), right), true);
});

test('free placement: pets and the basket stand on a temporary spot while their display is gone and go home when it is back', () => {
  const positions = {
    a: { x: 1500, y: 300, animal: 'chick', palette: 'default' },
    b: { x: 2400, y: 700, animal: 'chick', palette: 'default' },
    'resting-basket': { x: 3000, y: 900, animal: 'basket', palette: 'default' },
  };
  const { env } = start({ positions, displays: [main, right] }, ['a', 'b'], true);
  const saved = JSON.parse(JSON.stringify(env.files.get('positions.json')));
  const home = { a: at(env, 'a'), b: at(env, 'b'), basket: at(env, 'resting-basket') };
  assert.deepEqual(home.a, { x: 1500, y: 300 });
  for (const id of ['a', 'b', 'resting-basket']) assert.equal(inside(at(env, id), right), true, id + ' starts on the right display');
  env.state.displays = [main];
  env.state.primary = main;
  env.electron.screen.emit('display-removed');
  env.flush();
  for (const id of ['a', 'b', 'resting-basket']) assert.equal(inside(at(env, id), main), true, id + ' is pulled onto the display that is left');
  assert.deepEqual(env.files.get('positions.json'), saved, 'the temporary spots are not saved');
  env.state.displays = [main, right];
  env.electron.screen.emit('display-added');
  env.flush();
  assert.deepEqual({ a: at(env, 'a'), b: at(env, 'b'), basket: at(env, 'resting-basket') }, home, 'everyone is back on the saved spot');
  assert.deepEqual(env.files.get('positions.json'), saved);
});

test('free placement: a saved spot that is still off screen stays on a temporary spot, and a pet without a saved spot is only pulled in', () => {
  const positions = { a: { x: 1500, y: 300, animal: 'chick', palette: 'default' } };
  const { env } = start({ positions, displays: [main, right] }, ['a']);
  env.state.displays = [main];
  env.state.primary = main;
  env.electron.screen.emit('display-removed');
  env.flush();
  const pulled = at(env, 'a');
  // another display change while the right one is still missing changes nothing
  env.electron.screen.emit('display-metrics-changed');
  env.flush();
  assert.deepEqual(at(env, 'a'), pulled);
  assert.equal(inside(pulled, main), true);
  assert.equal(env.files.get('positions.json').a.x, 1500);
});

test('a new pet appears on the saved reference display, not on the primary one', () => {
  const saved = referenceOf(right);
  const { env } = start({ settings: { referenceDisplay: saved } }, ['a']);
  assert.equal(inside(at(env, 'a'), right), true);
  assert.deepEqual({ ...env.settings.referenceDisplay }, saved);
});

test('reset settings does not forget the reference display, and an unusable saved value is ignored', () => {
  const { env } = start({ positions: { a: { x: 300, y: 300 }, b: { x: 600, y: 300 } } });
  f8(env, 'a');
  const reference = referenceOf(right);
  assert.deepEqual(env.files.get('settings.json').referenceDisplay, reference);
  env.settings.petScale = 150;
  env.handlers.get('home:set')({}, 'resetSettings', true);
  const stored = env.files.get('settings.json');
  assert.equal(stored.petScale, 100);
  assert.deepEqual(stored.referenceDisplay, reference);
  assert.deepEqual({ ...env.settings.referenceDisplay }, reference);
  // a damaged value in settings.json means the primary display
  const damaged = start({ settings: { referenceDisplay: { id: 'x' } } }, ['a']);
  assert.equal(inside(at(damaged.env, 'a'), main), true);
});

test('after F8, a Shift-drag groups the pets and basket of the display they were moved to', () => {
  const positions = {
    a: { x: 640, y: 380, animal: 'chick', palette: 'default' },
    b: { x: 100, y: 100, animal: 'chick', palette: 'default' },
    'resting-basket': { x: 1100, y: 600, animal: 'basket', palette: 'default' },
  };
  const { env } = start({ positions }, ['a', 'b'], true);
  f8(env, 'a');
  const before = { a: at(env, 'a'), b: at(env, 'b'), basket: at(env, 'resting-basket') };
  for (const spot of Object.values(before)) assert.equal(inside(spot, right), true);
  const id = env.pets.get('a').win.webContents.id;
  env.electron.ipcMain.emit('drag-start', { sender: { id } }, { x: 0, y: 0, shift: true });
  env.electron.ipcMain.emit('drag-move', { sender: { id } }, { x: -30, y: -20 });
  for (const [name, from] of Object.entries(before)) assert.deepEqual(at(env, name === 'basket' ? 'resting-basket' : name), { x: from.x - 30, y: from.y - 20 }, name);
  env.electron.ipcMain.emit('drag-end', { sender: { id } }, true);
  const saved = env.files.get('positions.json');
  assert.deepEqual({ x: saved.b.x, y: saved.b.y }, { x: before.b.x - 30, y: before.b.y - 20 });
  assert.deepEqual({ x: saved['resting-basket'].x, y: saved['resting-basket'].y }, { x: before.basket.x - 30, y: before.basket.y - 20 });
});

// ---- Shift-drag in arrange mode ----

function groupDrag(env, id, dx, dy, { refreshMidway } = {}) {
  const event = { sender: { id: env.pets.get(id).win.webContents.id } };
  env.electron.ipcMain.emit('drag-start', event, { x: 0, y: 0, shift: true });
  env.electron.ipcMain.emit('drag-move', event, { x: dx, y: dy });
  const midway = Object.fromEntries([...env.pets.keys()].map((name) => [name, at(env, name)]));
  if (refreshMidway) refreshMidway();
  const held = Object.fromEntries([...env.pets.keys()].map((name) => [name, at(env, name)]));
  env.electron.ipcMain.emit('drag-end', event, true);
  env.flush();
  return { midway, held };
}

test('arrange mode: a Shift-drag carries the whole arrangement and the basket, and it stands again where it was on the same display', () => {
  const { env, refresh } = start({ settings: { arrangeMode: true } }, ['a', 'b', 'c'], true);
  const names = ['a', 'b', 'c', 'resting-basket'];
  const before = Object.fromEntries(names.map((id) => [id, at(env, id)]));
  const { midway, held } = groupDrag(env, 'b', -150, -90, { refreshMidway: refresh });
  for (const id of names) assert.deepEqual(midway[id], { x: before[id].x - 150, y: before[id].y - 90 }, `${id} moves with the hand`);
  // a poll while the hand holds the arrangement does not pull anyone back
  for (const id of names) assert.deepEqual(held[id], midway[id], `${id} stays in the hand`);
  for (const id of names) assert.deepEqual(at(env, id), before[id], `${id} is back in its place`);
  assert.equal(env.settings.referenceDisplay, undefined, 'the home display did not change');
  const saved = env.files.get('positions.json') ?? {};
  for (const id of ['a', 'b', 'c']) assert.equal(saved[id], undefined, `${id} keeps no saved spot of its own`);
});

test('arrange mode: a Shift-drag dropped on another display makes it the home display and the row stands there', () => {
  const { env, refresh } = start({ settings: { arrangeMode: true, arrangeShape: 'tower' } }, ['a', 'b', 'c'], true);
  const { midway } = groupDrag(env, 'b', 1400, -60, { refreshMidway: refresh });
  for (const id of ['a', 'b', 'c', 'resting-basket']) assert.equal(inside(midway[id], right), true, `${id} is on the next display while held`);
  assert.deepEqual({ ...env.settings.referenceDisplay }, referenceOf(right));
  assert.deepEqual(env.files.get('settings.json').referenceDisplay, referenceOf(right));
  refresh();
  const basket = at(env, 'resting-basket');
  assert.equal(basket.x, right.workArea.x + right.workArea.width - 56 - 8);
  assert.equal(basket.y, right.workArea.y + right.workArea.height - 68 - 8);
  for (const id of ['a', 'b', 'c']) {
    assert.equal(inside(at(env, id), right), true, id);
    assert.equal(at(env, id).x, basket.x, `${id} stands in the tower above the basket`);
  }
  // normal drag and F8 keep working afterwards
  f8(env, 'a');
  refresh();
  for (const id of ['a', 'b', 'c']) assert.equal(inside(at(env, id), main), true, `${id} after F8`);
});

test('arrange mode: a drag without Shift still moves one pet and it goes back on the drop', () => {
  const { env } = start({ settings: { arrangeMode: true } }, ['a', 'b'], true);
  const before = { a: at(env, 'a'), b: at(env, 'b') };
  const event = { sender: { id: env.pets.get('a').win.webContents.id } };
  env.electron.ipcMain.emit('drag-start', event, { x: 0, y: 0 });
  env.electron.ipcMain.emit('drag-move', event, { x: -40, y: -40 });
  assert.deepEqual(at(env, 'a'), { x: before.a.x - 40, y: before.a.y - 40 });
  assert.deepEqual(at(env, 'b'), before.b);
  env.electron.ipcMain.emit('drag-end', event, true);
  env.flush();
  assert.deepEqual(at(env, 'a'), before.a);
});

test('arrange mode: one pet alone (no basket) dropped by Shift on another display makes it the home display', () => {
  const { env, refresh } = start({ settings: { arrangeMode: true } }, ['a']);
  assert.equal(env.pets.size, 1);
  groupDrag(env, 'a', 1400, -60);
  assert.deepEqual({ ...env.settings.referenceDisplay }, referenceOf(right));
  refresh();
  assert.equal(inside(at(env, 'a'), right), true);
});

test('arrange mode: a new session that appears while the arrangement is carried waits for the drop and then joins it on the new home display', () => {
  const { env } = start({ settings: { arrangeMode: true } }, ['a', 'b']);
  const list = ['a', 'b', 'c'].map((id) => ({ id, state: 'working', since: env.clock.now, tool: 'openbot' }));
  const event = { sender: { id: env.pets.get('a').win.webContents.id } };
  env.electron.ipcMain.emit('drag-start', event, { x: 0, y: 0, shift: true });
  env.electron.ipcMain.emit('drag-move', event, { x: 1400, y: -60 });
  env.refreshPets(() => list);
  env.flush();
  assert.equal(env.pets.has('c'), false, 'the new pet is not shown on the old display while the hand holds the arrangement');
  env.electron.ipcMain.emit('drag-end', event, true);
  env.flush();
  env.refreshPets(() => list);
  env.flush();
  for (const pet of env.pets.values()) pet.win.webContents.emit('did-finish-load');
  env.flush();
  for (const id of ['a', 'b', 'c']) assert.equal(inside(at(env, id), right), true, `${id} stands on the home display`);
});

test('arrange mode: a new session while the arrangement is carried takes no place from a pet in the hand, even when the row is full', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `p${String(i).padStart(2, '0')}`);
  const { env } = start({ settings: { arrangeMode: true } }, ids);
  const before = [...env.pets.keys()].sort();
  const list = [...ids, 'new'].map((id) => ({ id, state: 'working', since: env.clock.now + (id === 'new' ? 1000 : 0), tool: 'openbot' }));
  const event = { sender: { id: env.pets.get(before[0]).win.webContents.id } };
  env.electron.ipcMain.emit('drag-start', event, { x: 0, y: 0, shift: true });
  env.electron.ipcMain.emit('drag-move', event, { x: -30, y: -30 });
  env.refreshPets(() => list);
  env.flush();
  assert.deepEqual([...env.pets.keys()].sort(), before, 'the same pets stay in the hand');
  env.electron.ipcMain.emit('drag-end', event, true);
  env.flush();
});
