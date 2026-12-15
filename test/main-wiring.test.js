const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { dirname } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const { startApp } = require('../src/main/startup');
const { createHomeSettings } = require('../src/main/home-settings');
const { registerHomeMessages, registerPetMessages } = require('../src/main/ipc');

function loadPetRefresh(animal, savedPositions, workAreaHeight = 800) {
  const filename = require.resolve('../src/main/main.js');
  const requireMain = createRequire(filename);
  const display = { workArea: { x: 0, y: 0, width: 1280, height: workAreaHeight } };
  const electron = {
    app: { requestSingleInstanceLock: () => false, quit() {}, on() {}, getPath: () => '.', getVersion: () => 'test' },
    screen: { getPrimaryDisplay: () => display, getDisplayNearestPoint: () => display },
    BrowserWindow: class {
      webContents = Object.assign(new EventEmitter(), { send() {} });
      setAlwaysOnTop() {}
      setVisibleOnAllWorkspaces() {}
      setBounds() {}
      loadFile() {}
      isDestroyed() { return false; }
      destroy() {}
    },
  };
  return runInNewContext(readFileSync(filename, 'utf8') + `
    settings.animals.openbot = animal;
    positions = savedPositions;
    ({ refreshPets, resetPositions, pets, settings, homeState });
  `, {
    animal, savedPositions, __dirname: dirname(filename), process: { argv: [], env: {} },
    require: (id) => {
      if (id === 'electron') return electron;
      if (id === 'fs') return { writeFileSync() {}, renameSync() {}, existsSync: () => true };
      if (id === '../providers') return {
        readPlanLimits: (_now, { includeCodex }) => ({ codex: includeCodex ? { plan: 'test' } : null }),
      };
      if (id === '../providers/hooks/setup') return {
        ...requireMain(id), hookEnabled: () => false, hookPromptsEnabled: () => false,
      };
      return requireMain(id);
    },
  }, { filename });
}

test('refresh removes disabled pets and Home drops cached session counts and usage', () => {
  const { refreshPets, pets, settings, homeState } = loadPetRefresh('cat', {});
  const session = { id: 'direct', tool: 'codex', state: 'working', since: Date.now() };
  const staleReader = ({ enabled }) => {
    assert.equal(enabled('codex'), settings.providers.codex !== false);
    return [session];
  };
  const codex = () => homeState().providers.find((provider) => provider.id === 'codex');
  refreshPets(staleReader);
  assert.equal(pets.has(session.id), true);
  assert.equal(codex().sessions, 1);
  assert.equal(codex().limits.plan, 'test');
  settings.providers.codex = false;
  refreshPets(staleReader);
  assert.equal(pets.has(session.id), false);
  assert.equal(codex().sessions, 0);
  assert.equal(codex().limits, null);
});

for (const [animal, first, second, third] of [
  ['chick', 'yellow', 'shell', 'fluffy'],
  ['rabbit', 'white', 'cream', 'strawberry'],
]) {
  test(`${animal}: a hidden or expired pet frees its skin without changing visible pets`, () => {
    const now = Date.now();
    const session = (id, state = 'working', minutesAgo = 0) =>
      ({ id, tool: 'openbot', state, since: now - minutesAgo * 60_000 });
    const saved = { x: 500, y: 650, animal, palette: first };
    const { refreshPets, pets } = loadPetRefresh(animal, {
      sleeping: saved, expired: saved,
    });
    const sleeping = session('sleeping', 'idle', 30);
    const expired = session('expired', 'working', 181);
    const a = session('a');
    const b = session('b');
    refreshPets(() => [sleeping, expired, a, b]);
    assert.equal(pets.has(sleeping.id), false);
    assert.equal(pets.has(expired.id), false);
    assert.equal(pets.get(a.id).palette, first, 'first visible pet');
    assert.equal(pets.get(b.id).palette, second);

    const visible = pets.get(b.id);
    const c = session('c');
    refreshPets(() => [sleeping, expired, session('a', 'working', 181), b, c]);
    assert.equal(pets.get(b.id), visible);
    assert.equal(visible.palette, second, 'visible pet keeps its skin when the first frees up');
    assert.equal(pets.get(c.id).palette, first, 'next visible pet takes the freed skin');

    refreshPets(() => [b, c, session('sleeping')]);
    assert.equal(pets.get(sleeping.id).palette, third, 'returning pet takes a free skin');
    assert.equal(pets.get(b.id).palette, second);
  });
}

test('a gray hamster keeps its basket preview after a position reset and another refresh', () => {
  const now = Date.now();
  const first = { id: 'first', tool: 'openbot', state: 'working', since: now - 1000 };
  const hamster = { id: 'hamster', tool: 'openbot', state: 'working', since: now };
  const { refreshPets, resetPositions, pets } = loadPetRefresh('hamster', {});
  refreshPets(() => [first, hamster]);
  assert.equal(pets.get(hamster.id).palette, 'gray');

  resetPositions();
  const resting = { ...hamster, state: 'idle', since: now - 30 * 60_000 };
  const readSessions = () => [first, resting];
  refreshPets(readSessions);
  assert.equal(pets.has(hamster.id), false);
  const basket = pets.get('resting-basket');
  assert.equal(basket.session.resting[0].palette, 'gray', 'on entering the basket');

  refreshPets(readSessions);
  assert.equal(basket.session.resting[0].palette, 'gray', 'on the next refresh');
});

test('connects home and pet before the first refresh and coalesces early launches', async () => {
  const app = new EventEmitter();
  const { promise, resolve } = Promise.withResolvers();
  app.whenReady = () => promise;
  const calls = [];
  const started = startApp({
    app,
    restore: () => { calls.push('restore'); return true; },
    connect: () => calls.push('connect'),
    prepareTray: () => calls.push('tray'),
    refresh: () => calls.push('refresh'),
    openHome: (initial) => calls.push(['home', initial]),
    startPolling: () => calls.push('poll'),
  });
  app.emit('second-instance');
  app.emit('second-instance');
  assert.deepEqual(calls, []);
  resolve();
  await started;
  assert.deepEqual(calls, ['restore', 'connect', 'tray', 'refresh', ['home', true], 'poll']);
  app.emit('second-instance');
  assert.deepEqual(calls.at(-1), ['home', undefined]);
});

test('an early second launch can open Home even if normal startup would leave it closed', async () => {
  const app = new EventEmitter();
  app.whenReady = () => Promise.resolve();
  const opened = [];
  const started = startApp({
    app, restore: () => false, connect() {}, prepareTray() {}, refresh() {}, startPolling() {},
    openHome: (initial) => opened.push(initial),
  });
  app.emit('second-instance');
  await started;
  assert.deepEqual(opened, [false]);
});

test('a Home animal change saves before refresh and keeps the previous choice on failure', () => {
  const settings = { providers: {}, animals: {} };
  const calls = [];
  let canSave = true;
  const update = createHomeSettings({
    settings, providerIds: ['claude-code', 'codex'], hookProviders: {},
    saveSettings: (next) => { calls.push(['save', next.animals.codex]); return canSave; },
    refresh: () => calls.push(['refresh', settings.animals.codex]),
  });
  const handlers = new Map();
  registerHomeMessages({ handle: (name, handler) => handlers.set(name, handler) }, {
    homeState: (error = null) => ({ error, animal: settings.animals.codex }), update,
    providers: [{ dir: () => '/allowed', url: 'https://example.com' }],
    openPath: (folder) => calls.push(['folder', folder]),
    openExternal: (url) => calls.push(['url', url]),
  });
  const set = handlers.get('home:set');
  assert.deepEqual(set({}, 'animal:codex', 'chick'), { error: null, animal: 'chick' });
  assert.match(set({}, 'animal:codex', 'cat').error, /이미/);
  canSave = false;
  assert.match(set({}, 'animal:codex', 'rabbit').error, /저장하지 못했어요/);
  assert.equal(settings.animals.codex, 'chick');
  handlers.get('home:open-folder')({}, '/other');
  handlers.get('home:open-link')({}, 'https://other.example.com');
  handlers.get('home:open-folder')({}, '/allowed');
  handlers.get('home:open-link')({}, 'https://example.com');
  assert.deepEqual(calls, [
    ['save', 'chick'], ['refresh', 'chick'], ['save', 'rabbit'], ['folder', '/allowed'], ['url', 'https://example.com'],
  ]);
});

test('pet drag uses the original pet and saves its final position', () => {
  const handlers = new Map();
  const pet = { pos: { x: 15, y: 20 } };
  let drag = null;
  const saved = [];
  registerPetMessages({ on: (name, handler) => handlers.set(name, handler) }, {
    petOf: (event) => event.pet, layout() {}, getDrag: () => drag,
    setDrag: (value) => { drag = value; }, savePlacement: ({ pos }) => saved.push(pos),
  });
  handlers.get('drag-start')({ pet }, { x: 3, y: 7 });
  handlers.get('drag-move')({ pet: {} }, { x: 50, y: 50 });
  assert.deepEqual(pet.pos, { x: 15, y: 20 });
  handlers.get('drag-move')({ pet }, { x: 13, y: 2 });
  handlers.get('drag-end')({ pet }, true);
  assert.deepEqual(saved, [{ x: 25, y: 15 }]);
  assert.equal(drag, null);
});

function layOutPet(workAreaHeight, y) {
  const session = { id: 'pet', tool: 'openbot', state: 'working', since: Date.now() };
  const { refreshPets, pets } = loadPetRefresh('chick', { pet: { x: 500, y } }, workAreaHeight);
  refreshPets(() => [session]);
  const pet = pets.get(session.id);
  const layouts = [];
  const bounds = [];
  pet.win.setBounds = (next) => bounds.push(next);
  pet.win.showInactive = () => {};
  pet.win.webContents.send = (channel, message) => {
    if (channel === 'layout') layouts.push(message);
  };

  pet.win.webContents.emit('did-finish-load');
  pet.open = true;
  pet.win.webContents.emit('did-finish-load');
  return { closedBounds: bounds[0], openBounds: bounds[1], layout: layouts[1] };
}

test('layout reports the visible window height when an open bubble extends below the work area', () => {
  const down = layOutPet(580, 250);
  assert.equal(down.openBounds.y, 250);
  assert.equal(down.openBounds.height, 460);
  assert.equal(down.layout.dir, 'down');
  assert.equal(down.layout.H, 460);
  assert.equal(down.layout.visH, 330);

  const up = layOutPet(720, 500);
  assert.equal(up.layout.dir, 'up');
  assert.equal(up.layout.visH, 460);
});

test('layout opens upward when there is more room above and keeps the pet in place', () => {
  for (const [workAreaHeight, y] of [[480, 380], [720, 390]]) {
    const { closedBounds, openBounds, layout } = layOutPet(workAreaHeight, y);
    assert.equal(layout.dir, 'up');
    assert.equal(openBounds.y, 0);
    assert.equal(openBounds.width, 340);
    assert.equal(openBounds.height, 460);
    assert.equal(layout.catTop, y);
    assert.equal(openBounds.x + layout.catLeft, closedBounds.x);
    assert.equal(openBounds.y + layout.catTop, closedBounds.y);
  }
});
