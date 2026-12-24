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

function loadPetRefresh(animal, savedPositions, workAreaHeight = 800, initialFiles = {}, startupHookUpdate,
  { platform = 'win32', appData = '.', env = {}, readDesktopSessions } = {}) {
  const files = new Map(Object.entries({ 'positions.json': savedPositions, ...initialFiles }));
  const ipc = new EventEmitter();
  const homeHandlers = new Map();
  const clock = { now: Date.now() };
  const timers = [];
  const flush = () => {
    while (timers.length) {
      clock.now += 16;
      timers.shift()();
    }
  };
  const filename = require.resolve('../src/main/main.js');
  const requireMain = createRequire(filename);
  const display = { workArea: { x: 0, y: 0, width: 1280, height: workAreaHeight } };
  let started;
  const electron = {
    app: {
      requestSingleInstanceLock: () => Boolean(startupHookUpdate), whenReady: () => Promise.resolve(),
      quit() {}, on() {}, getPath: (name) => name === 'appData' ? appData : '.', getVersion: () => 'test',
    },
    nativeImage: { createFromPath: () => ({ isEmpty: () => false }) },
    Tray: class extends EventEmitter {
      setToolTip() {}
    },
    ipcMain: Object.assign(ipc, { handle: (channel, callback) => homeHandlers.set(channel, callback) }),
    screen: Object.assign(new EventEmitter(), {
      getPrimaryDisplay: () => display, getDisplayNearestPoint: () => display,
    }),
    BrowserWindow: class {
      webContents = Object.assign(new EventEmitter(), { send() {} });
      events = new EventEmitter();
      on(event, handler) { this.events.on(event, handler); return this; }
      once(event, handler) { this.events.once(event, handler); return this; }
      setMenu() {}
      show() {}
      setAlwaysOnTop() {}
      setVisibleOnAllWorkspaces() {}
      setBounds(bounds) { if (!this.minimized) this.bounds = bounds; }
      setPosition() {}
      ignoring = false;
      setIgnoreMouseEvents(value) { this.ignoring = value; }
      visible = false;
      minimized = false;
      isVisible() { return this.visible; }
      isMinimized() {
        if (this.destroyed) throw new Error('Object has been destroyed');
        return this.minimized;
      }
      showInactive() {
        this.visible = true;
        this.minimized = false;
        this.shownBounds = this.bounds;
      }
      loadFile() {}
      focused = false;
      isFocused() { return this.focused; }
      focus() { this.focused = true; }
      isDestroyed() { return this.destroyed ?? false; }
      destroy() {
        this.destroyed = true;
        this.events.emit('closed');
      }
    },
  };
  const main = runInNewContext(readFileSync(filename, 'utf8') + `
    if (!startupHookUpdate) {
      restoreSettings();
      settings.animals.openbot = animal;
      connectMessages();
    }
    ({ tick, refreshPets, resetPositions, pets, settings, homeState, isHomeOpen: () => Boolean(homeWin), openHome, getHome: () => homeWin });
  `, {
    animal, Date: class extends Date { static now() { return clock.now; } },
    startupHookUpdate,
    setTimeout: (fn) => timers.push(fn), setInterval() {}, __dirname: dirname(filename),
    process: { argv: [], env, platform },
    require: (id) => {
      if (id === 'node:perf_hooks') return { performance: { now: () => clock.now } };
      if (id === 'electron') return electron;
      if (id === 'fs') return {
        writeFileSync: (name, json) => files.set(name, JSON.parse(json)),
        renameSync: (source, dest) => { files.set(dest, files.get(source)); files.delete(source); },
        readFileSync: (name) => JSON.stringify(files.get(name)),
        existsSync: () => true,
      };
      if (id === '../providers') return {
        readDesktopSessions: readDesktopSessions || (() => main.sessions ?? []),
        readPlanLimits: (_now, { includeCodex }) => ({ codex: includeCodex ? { plan: 'test' } : null }),
      };
      if (id === '../providers/hooks/reader') return { cleanHookLogs() {} };
      if (id === '../providers/hooks/setup') return {
        ...requireMain(id), configPath: () => 'mock-hook.json',
        hookEnabled: (id) => Boolean(startupHookUpdate) && id === 'cursor', hookPromptsEnabled: () => false,
        updateHookScript: startupHookUpdate,
      };
      if (id === './startup') return { startApp: (options) => { started = startApp(options); return started; } };
      return requireMain(id);
    },
  }, { filename });
  return { ...main, ipc, homeHandlers, files, display, screen: electron.screen, flush, clock, started,
    setSessions: (list) => { main.sessions = list; } };
}

test('Home and session polling use the same OpenBot database under Electron appData', () => {
  const path = require('node:path');
  const cases = [
    { platform: 'darwin', appData: path.join('home', 'Library', 'Application Support'), env: {} },
    { platform: 'win32', appData: path.join('profile', 'AppData', 'Roaming'),
      env: { APPDATA: path.join('profile', 'AppData', 'Roaming') } },
  ];
  for (const { platform, appData, env } of cases) {
    let db;
    const { homeState, tick } = loadPetRefresh('chick', {}, 800, {}, undefined, {
      platform, appData, env, readDesktopSessions: (options) => { db = options.openBotFile; return []; },
    });
    tick();
    assert.equal(homeState().providers.find((provider) => provider.id === 'openbot').dir, path.join(appData, 'OpenBot'));
    assert.equal(db, path.join(appData, 'OpenBot', 'openbot.db'));
  }
});

test('Home omits Windows hook providers and rejects hook settings outside Windows', () => {
  for (const platform of ['darwin', 'linux']) {
    const { homeState, homeHandlers } = loadPetRefresh('chick', {}, 800, {}, undefined, { platform });
    const state = homeState();
    assert.deepEqual(Array.from(state.providers, (provider) => provider.id), ['claude-code', 'codex', 'openbot']);
    assert.equal(state.hooksSupported, false);
    for (const key of ['provider:grok', 'provider:gemini', 'provider:cursor', 'hookPrompts', 'clearHookLogs']) {
      assert.match(homeHandlers.get('home:set')({}, key, true).error, /Windows/);
    }
  }
  const { homeState } = loadPetRefresh('chick', {});
  assert.equal(homeState().hooksSupported, true);
  assert.deepEqual(Array.from(homeState().providers.filter((provider) => provider.usesHook), (provider) => provider.id),
    ['grok', 'gemini', 'cursor']);
});

test('startup opens Home with the hook update warning even after Home has been seen', async () => {
  const { started, homeHandlers, isHomeOpen } = loadPetRefresh('cat', {}, 800, {
    'settings.json': { homeSeen: true },
  }, () => { throw new Error('simulated hook write failure'); });
  await started;

  assert.equal(isHomeOpen(), true, 'startup opens Home for the warning');
  assert.match(homeHandlers.get('home:get')().hookSetupError, /기존 훅을 업데이트하지 못했어요/);
});

test('startup leaves previously seen Home closed when the hook update succeeds', async () => {
  let updates = 0;
  const { started, homeState, isHomeOpen } = loadPetRefresh('cat', {}, 800, {
    'settings.json': { homeSeen: true },
  }, () => { updates += 1; });
  await started;

  assert.equal(updates, 1);
  assert.equal(homeState().hookSetupError, null);
  assert.equal(isHomeOpen(), false);
});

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

test('a lone rabbit restores its saved spot skin on startup', () => {
  const { clock, refreshPets, pets } = loadPetRefresh('rabbit', {
    rabbit: { x: 500, y: 650, animal: 'rabbit', palette: 'spot' },
  });
  refreshPets(() => []);
  refreshPets(() => [{ id: 'rabbit', tool: 'openbot', state: 'working', since: clock.now }]);
  assert.equal(pets.get('rabbit').palette, 'spot');
});

test('startup reserves saved rabbit skins oldest first before filling free skins', () => {
  const { clock, refreshPets, pets } = loadPetRefresh('rabbit', {
    older: { x: 400, y: 650, animal: 'rabbit', palette: 'spot' },
    newer: { x: 500, y: 650, animal: 'rabbit', palette: 'spot' },
    savedWhite: { x: 600, y: 650, animal: 'rabbit', palette: 'white' },
  });
  const sessions = ['newer', 'older', 'savedWhite'].map((id, index) => ({
    id, tool: 'openbot', state: 'working', since: clock.now,
    startedAt: clock.now - 1000 * index,
  }));
  refreshPets(() => sessions);
  assert.equal(pets.get('older').palette, 'spot');
  assert.equal(pets.get('newer').palette, 'cream');
  assert.equal(pets.get('savedWhite').palette, 'white');
});

test('a deferred pet keeps its saved skin ahead of another newcomer', () => {
  const t = loadPetRefresh('rabbit', {
    drag: { x: 400, y: 650, animal: 'rabbit', palette: 'spot' },
    saved: { x: 600, y: 650, animal: 'rabbit', palette: 'white' },
  });
  const newSession = (id, offset) => ({
    id, tool: 'openbot', state: 'working', since: t.clock.now + offset,
  });
  const dragged = newSession('drag', 0);
  t.setSessions([dragged]);
  t.tick();
  const win = t.pets.get('drag').win;
  win.webContents.id = 'drag';
  win.webContents.emit('did-finish-load');
  const event = { sender: { id: 'drag' } };
  t.ipc.emit('drag-start', event, { x: 0, y: 0, shift: false });
  t.homeHandlers.get('home:set')({}, 'arrangeMode', true);

  const other = newSession('other', -2000);
  const saved = newSession('saved', -1000);
  t.setSessions([dragged, saved]);
  t.tick();
  assert.equal(t.pets.has('saved'), false);
  t.setSessions([dragged, other, saved]);
  t.tick();
  assert.equal(t.pets.has('other'), false);

  t.ipc.emit('drag-end', event, true);
  assert.equal(t.pets.get('saved').palette, 'white');
  assert.equal(t.pets.get('other').palette, 'cream');
  assert.equal(t.pets.get('drag').palette, 'spot');
});

test('startup uses the first free rabbit skins for missing or incompatible saved skins', () => {
  const { clock, refreshPets, pets } = loadPetRefresh('rabbit', {
    invalid: { x: 500, y: 650, animal: 'rabbit', palette: 'obsolete' },
    otherAnimal: { x: 600, y: 650, animal: 'cat', palette: 'spot' },
  });
  const ids = ['missing', 'invalid', 'otherAnimal'];
  refreshPets(() => ids.map((id) => ({ id, tool: 'openbot', state: 'working', since: clock.now })));
  assert.deepEqual(ids.map((id) => pets.get(id).palette), ['white', 'cream', 'strawberry']);
});

test('a white rabbit entering the basket frees white while the cream rabbit keeps cream', () => {
  const { clock, refreshPets, pets } = loadPetRefresh('rabbit', {});
  const rabbit = (id) => ({ id, tool: 'openbot', state: 'working', since: clock.now });
  const white = rabbit('white');
  const cream = rabbit('cream');
  const resting = { ...white, state: 'idle', since: clock.now - 30 * 60_000 };
  refreshPets(() => [white, cream]);
  assert.equal(pets.get('white').palette, 'white');
  refreshPets(() => [resting, cream]);
  assert.equal(pets.has('white'), false);
  assert.equal(pets.get('cream').palette, 'cream');
  refreshPets(() => [resting, cream, rabbit('new')]);
  assert.equal(pets.get('cream').palette, 'cream');
  assert.equal(pets.get('new').palette, 'white');
});

test('a rabbit returning from the startup basket takes the first free skin', () => {
  const { clock, refreshPets, pets } = loadPetRefresh('rabbit', {
    rabbit: { x: 500, y: 650, animal: 'rabbit', palette: 'spot' },
  });
  const rabbit = { id: 'rabbit', tool: 'openbot', state: 'working', since: clock.now };
  refreshPets(() => [{ ...rabbit, state: 'idle', since: clock.now - 30 * 60_000 }]);
  assert.equal(pets.get('resting-basket').session.resting[0].palette, 'spot');
  refreshPets(() => [rabbit]);
  assert.equal(pets.get('rabbit').palette, 'white');
});

test('a saved rabbit restores its startup skin when its provider is read later', () => {
  const { clock, refreshPets, pets } = loadPetRefresh('rabbit', {
    rabbit: { x: 500, y: 650, animal: 'rabbit', palette: 'spot' },
  });
  const first = { id: 'first', tool: 'claude-code', state: 'working', since: clock.now };
  const rabbit = { id: 'rabbit', tool: 'openbot', state: 'working', since: clock.now };
  refreshPets(() => [first]);
  refreshPets(() => [first, rabbit]);
  assert.equal(pets.get('rabbit').palette, 'spot');

  refreshPets(() => [first, { ...rabbit, state: 'idle', since: clock.now - 30 * 60_000 }]);
  assert.equal(pets.has('rabbit'), false);
  refreshPets(() => [first, rabbit]);
  assert.equal(pets.get('rabbit').palette, 'white');
});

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


test('a minimized basket and a hidden pet reappear at their current placement without focus', () => {
  const basketId = 'resting-basket';
  const free = { pet: { x: 200, y: 300 }, [basketId]: { x: 350, y: 400 } };
  for (const arrangeMode of [false, true]) {
    const main = loadPetRefresh('chick', free, 800, { 'settings.json': { arrangeMode } });
    const sessions = [
      { id: 'pet', tool: 'openbot', state: 'working', since: main.clock.now },
      { id: 'resting', tool: 'openbot', state: 'idle', since: main.clock.now - 60 * 60_000 },
    ];
    const refresh = () => main.refreshPets(() => sessions);
    refresh();
    const pet = main.pets.get('pet');
    const basket = main.pets.get(basketId);
    refresh();
    assert.equal(basket.win.isVisible(), false, 'wait for the renderer before the first show');
    for (const entry of [pet, basket]) entry.win.webContents.emit('did-finish-load');
    assert.deepEqual([basket.pos.x, basket.pos.y], arrangeMode ? [1216, 724] : [350, 400]);
    basket.win.minimized = true;
    basket.win.bounds = { ...basket.win.bounds, x: 0, y: 0 };
    pet.win.visible = false;
    delete basket.win.shownBounds;
    delete pet.win.shownBounds;
    refresh();
    for (const entry of [basket, pet]) {
      assert.equal(main.pets.get(entry.id), entry, 'reuse the existing window');
      assert.equal(entry.win.isMinimized(), false);
      assert.equal(entry.win.isVisible(), true);
      assert.equal(entry.win.isFocused(), false);
      assert.ok(entry.win.shownBounds);
      assert.deepEqual([entry.win.bounds.x, entry.win.bounds.y], [entry.pos.x, entry.pos.y]);
      delete entry.win.shownBounds;
    }
    refresh();
    assert.equal(basket.win.shownBounds, undefined, 'do not re-show a visible window');
    assert.equal(pet.win.shownBounds, undefined);
  }
});

test('a closed pet window is recreated without interrupting the basket refresh', () => {
  const basketId = 'resting-basket';
  const saved = { pet: { x: 200, y: 300, animal: 'chick', palette: 'quail' } };
  const { pets, clock, refreshPets } = loadPetRefresh('chick', saved);
  const sessions = [
    { id: 'pet', tool: 'openbot', state: 'working', since: clock.now },
    { id: 'resting', tool: 'openbot', state: 'idle', since: clock.now - 60 * 60_000 },
  ];
  refreshPets(() => sessions);
  const old = pets.get('pet');
  const basket = pets.get(basketId);
  old.win.webContents.emit('did-finish-load');
  old.win.destroy();
  refreshPets(() => [...sessions, { ...sessions[1], id: 'another-resting' }]);
  const pet = pets.get('pet');
  assert.notEqual(pet, old);
  assert.equal(pet.win.isDestroyed(), false);
  assert.equal(pet.palette, 'quail');
  assert.deepEqual([pet.pos.x, pet.pos.y], [200, 300]);
  assert.equal(pets.get(basketId), basket);
  assert.equal(basket.session.resting.length, 2);
});

test('one display hour is shared by collection, free placement, the basket and Home', () => {
  const main = loadPetRefresh('chick', {});
  const { clock, settings, refreshPets, pets, homeState } = main;
  const sessions = [59, 61].map((minutes) => ({
    id: String(minutes), state: 'idle', since: clock.now - minutes * 60_000, tool: 'openbot',
  }));
  const reader = ({ now, historyMs }) => {
    assert.equal(now, clock.now);
    assert.equal(historyMs, settings.displayHours * 3_600_000);
    return sessions;
  };
  const view = () => [
    Array.from(pets.get('resting-basket').session.resting, (s) => s.id),
    homeState().providers.find((provider) => provider.id === 'openbot').sessions,
  ];
  refreshPets(reader);
  assert.deepEqual(view(), [['59', '61'], 2]);
  settings.displayHours = 1;
  refreshPets(reader);
  assert.deepEqual(view(), [['59'], 1]);
});

test('arranged positions reopen separately and row changes close bubbles without recreating pets', () => {
  const free = { cat: { x: 200, y: 300 }, 'resting-basket': { x: 350, y: 400 } };
  const main = loadPetRefresh('chick', free);
  const { clock, settings, refreshPets, pets, ipc, files, flush } = main;
  const basketId = 'resting-basket';
  const date = clock.now;
  const session = (id, state, minutes) => ({ id, state, tool: 'openbot', since: date - minutes * 60_000 });
  const cat = session('cat', 'working', 1);
  const idle = session('idle', 'idle', 30);
  const waiting = session('waiting', 'waiting', 5);
  const moreRecent = session('new-waiting', 'waiting', 0);
  let list = [cat, idle, waiting];
  main.setSessions(list);
  const read = () => list;
  refreshPets(read);
  const current = pets.get('cat');
  const basket = pets.get(basketId);
  current.win.webContents.emit('did-finish-load');
  basket.win.webContents.emit('did-finish-load');
  const coords = (pet) => [pet.pos.x, pet.pos.y];
  const workingFree = coords(current);
  const basketFree = coords(basket);
  const freeSnapshot = JSON.stringify(files.get('positions.json'));
  assert.deepEqual(basketFree, [350, 400]);
  const from = [];
  current.win.setBounds = ({ x, y }) => from.push([x, y]);
  current.open = true;
  settings.arrangeMode = true;
  refreshPets(read);
  assert.equal(current.open, false);
  flush();
  assert.ok(from.length > 1);
  assert.deepEqual(from.at(-1), coords(current));
  assert.equal(pets.get('cat'), current);
  assert.deepEqual(coords(basket), [1216, 724]);
  assert.deepEqual(coords(pets.get('waiting')), [1152, 724]);
  assert.deepEqual(coords(current), [1088, 724]);

  current.open = true;
  list = [...list, moreRecent];
  main.setSessions(list);
  refreshPets(read);
  assert.equal(current.open, false);
  flush();
  assert.deepEqual(coords(current), [1024, 724]);
  // An unchanged row leaves open bubbles and the running renderer alone.
  current.open = true;
  refreshPets(read);
  assert.equal(current.open, true);

  for (const pet of [current, basket]) {
    const original = coords(pet);
    const event = { sender: { id: pet.id } };
    pet.win.webContents.id = pet.id;
    ipc.emit('drag-start', event, { x: 0, y: 0 });
    ipc.emit('drag-move', event, { x: -100, y: -150 });
    assert.notDeepEqual(coords(pet), original);
    ipc.emit('drag-end', event, true);
    flush();
    assert.deepEqual(coords(pet), original);
  }
  assert.equal(JSON.stringify(files.get('positions.json')), freeSnapshot);
  const reopened = loadPetRefresh('chick', files.get('positions.json'), 800, {
    'arranged-positions.json': files.get('arranged-positions.json'),
    'settings.json': { arrangeMode: true },
  });
  reopened.refreshPets(read);
  assert.deepEqual(coords(reopened.pets.get('cat')), coords(current));
  for (let i = 0; i < 2; i++) {
    settings.arrangeMode = false;
    refreshPets(read);
    flush();
    assert.deepEqual(coords(current), workingFree);
    assert.deepEqual(coords(basket), basketFree);
    settings.arrangeMode = true;
    refreshPets(read);
    flush();
  }
  reopened.settings.arrangeMode = false;
  reopened.refreshPets(read);
  assert.deepEqual(coords(reopened.pets.get('cat')), workingFree);

  main.display.workArea = { x: 50, y: 20, width: 640, height: 480 };
  main.screen.emit('display-removed');
  flush();
  assert.deepEqual(coords(basket), [626, 424]);
  assert.equal(current.pos.y, basket.pos.y);
  assert.ok(current.pos.x >= 50 && current.pos.x < basket.pos.x);
});

test('old settings gain missing defaults and reset only changes display settings', () => {
  const olderSettings = { homeSeen: true, animals: { claude: 'cat' }, providers: { codex: false }, bubbleOpacity: 40 };
  const oldPositions = { 'resting-basket': { x: 412, y: 187 } };
  const { homeState, files, settings } = loadPetRefresh('chick', oldPositions, 800, { 'settings.json': olderSettings });
  assert.deepEqual({ ...homeState().settings }, {
    bubbleOpacity: 40, textSize: 'normal', alwaysOnTop: true, displayHours: 3, arrangeMode: false, arrangeShape: 'row', arrangeCorner: 'bottom-right', petScale: 100,
    closeBubbleOnOutside: true, bubbleTextColor: 'auto',
  });
  assert.equal(files.get('settings.json').homeSeen, true);
  const saved = [];
  const update = createHomeSettings({
    settings, saveSettings: (data) => { saved.push(data); return true; },
    setOpenAtLogin: () => assert.fail('reset cannot write the startup registration'),
    refresh() {},
  });
  assert.ok(update('bubbleOpacity', -1));
  assert.ok(update('displayHours', '1'));
  assert.ok(update('textSize', 'giant'));
  assert.ok(update('arrangeMode', 1));
  assert.ok(update('alwaysOnTop', 'false'));
  assert.ok(update('closeBubbleOnOutside', 'false'));
  update('resetSettings', false);
  assert.equal(saved.length, 0);
  update('displayHours', 1);
  update('arrangeMode', true);
  update('closeBubbleOnOutside', false);
  update('resetSettings', true);
  assert.equal(saved.length, 4);
  assert.equal(settings.closeBubbleOnOutside, true);
  assert.equal(settings.bubbleOpacity, 88);
  assert.equal(settings.displayHours, 3);
  assert.equal(settings.arrangeMode, false);
  assert.deepEqual({ ...saved.at(-1).providers }, olderSettings.providers);
  assert.equal(saved.at(-1).animals.claude, 'cat');
  assert.deepEqual(files.get('positions.json'), oldPositions);
});


test('an arranged pet stays on screen during a drag when a waiting session takes priority', () => {
  const main = loadPetRefresh('chick', {}, 800, { 'settings.json': { arrangeMode: true } });
  main.display.workArea.width = 128;
  const session = (id, state) => ({ id, state, since: main.clock.now, tool: 'openbot' });
  const working = session('working', 'working');
  const waiting = session('waiting', 'waiting');
  main.refreshPets(() => [working]);
  const pet = main.pets.get(working.id);
  pet.win.webContents.id = 'working';
  const event = { sender: { id: 'working' } };
  main.ipc.emit('drag-start', event, { x: 0, y: 0 });
  main.ipc.emit('drag-move', event, { x: 30, y: -100 });
  main.setSessions([working, waiting]);
  main.refreshPets(() => [working, waiting]);
  assert.equal(main.pets.get(working.id), pet);
  assert.ok(!main.pets.has(waiting.id));
  main.ipc.emit('drag-end', event, true);
  assert.ok(!main.pets.has(working.id));
  assert.ok(main.pets.has(waiting.id));
});

for (const arrangeMode of [false, true]) {
  test(`a saved overlap with the basket survives ${arrangeMode ? 'turning off arrangement' : 'free-mode startup'}`, () => {
    // QA's screen coordinates converted to Electron coordinates at 150% scaling.
    const free = { pet: { x: 368, y: 613 }, 'resting-basket': { x: 345, y: 568 } };
    const main = loadPetRefresh('chick', free, 800, { 'settings.json': { arrangeMode } });
    const list = [
      { id: 'pet', state: 'working', since: main.clock.now, tool: 'openbot' },
      { id: 'resting', state: 'idle', since: main.clock.now - 30 * 60_000, tool: 'openbot' },
    ];
    const refresh = () => main.refreshPets(() => list);
    refresh();
    if (arrangeMode) {
      assert.notEqual(main.pets.get('pet').pos.x, free.pet.x);
      main.settings.arrangeMode = false;
      refresh();
    }
    main.flush();
    for (const [id, spot] of Object.entries(free)) {
      const { x, y } = main.files.get('positions.json')[id];
      assert.deepEqual({ x, y }, spot);
    }
    assert.deepEqual({ ...main.pets.get('pet').pos }, free.pet);
    assert.deepEqual({ ...main.pets.get('resting-basket').pos }, free['resting-basket']);
  });
}

test('restoring free placement after a display disconnect avoids overlap and preserves stored coordinates', () => {
  const free = { one: { x: -400, y: 400 }, two: { x: -300, y: 400 }, onScreen: { x: 0, y: 400 } };
  const main = loadPetRefresh('chick', free, 800, { 'settings.json': { arrangeMode: true } });
  const { overlaps } = require('../src/core/pet-placement');
  const list = Object.keys(free).map((id) => ({ id, state: 'working', since: main.clock.now, tool: 'openbot' }));
  main.refreshPets(() => list);
  main.settings.arrangeMode = false;
  main.refreshPets(() => list);
  main.flush();
  assert.equal(overlaps(main.pets.get('one').pos, main.pets.get('two').pos), false);
  assert.deepEqual({ ...main.pets.get('onScreen').pos }, free.onScreen);
  assert.equal(overlaps(main.pets.get('one').pos, main.pets.get('onScreen').pos), false);
  assert.equal(overlaps(main.pets.get('two').pos, main.pets.get('onScreen').pos), false);
  assert.deepEqual(main.files.get('positions.json'), free);
});

// Two displays side by side; pets a and b and the basket stand on the left one, c on the right one.
function loadShiftDrag(files = {}, rightHeight = 800) {
  const now = Date.now();
  const main = loadPetRefresh('chick', { a: { x: 100, y: 300 }, b: { x: 400, y: 500 }, c: { x: 1500, y: 300 }, d: { x: 1800, y: 400 } }, 800, files);
  const left = { id: 1, workArea: { x: 0, y: 0, width: 1280, height: 800 } };
  const right = { id: 2, workArea: { x: 1280, y: 0, width: 1280, height: rightHeight } };
  main.screen.getDisplayNearestPoint = (point) => (point.x >= 1280 ? right : left);
  main.screen.getAllDisplays = () => [left, right];
  main.screen.getPrimaryDisplay = () => left;
  const session = (id, state = 'working', minutesAgo = 0) => ({ id, tool: 'openbot', state, since: now - minutesAgo * 60_000 });
  const list = [session('a'), session('b'), session('c'), session('d'), session('rest', 'idle', 30)];
  main.setSessions(list);
  main.refreshPets(() => list);
  for (const pet of main.pets.values()) { pet.win.webContents.id = pet.id; pet.win.webContents.emit('did-finish-load'); }
  const pos = (id) => ({ ...main.pets.get(id).pos });
  const drag = (id, moves, shift, end = true) => {
    const event = { sender: { id } };
    main.ipc.emit('drag-start', event, { x: 0, y: 0, shift });
    for (const move of moves) main.ipc.emit('drag-move', event, move);
    if (end) main.ipc.emit('drag-end', event, true);
  };
  const writes = [];
  const set = main.files.set.bind(main.files);
  main.files.set = (key, value) => { if (key === 'positions.json') writes.push(JSON.parse(JSON.stringify(value))); return set(key, value); };
  return { ...main, pos, drag, writes };
}

test('dragging the basket to another display changes where new pets appear', () => {
  const t = loadShiftDrag();
  const before = t.pos('a');
  const basket = 'resting-basket';
  const move = { x: 400, y: 0 };
  t.drag(basket, [move], false, false);
  assert.ok(t.pos(basket).x >= 1280);
  assert.equal(t.settings.referenceDisplay, undefined);
  t.ipc.emit('drag-end', { sender: { id: basket } }, true);
  const sessions = [...t.pets.values()].flatMap((pet) => pet.id === basket ? pet.session.resting : [pet.session]);
  t.refreshPets(() => [...sessions, { id: 'new', tool: 'openbot', state: 'working', since: t.clock.now }]);
  assert.ok(t.pos('new').x >= 1280, 'new pet appears on the basket display');
  assert.equal(t.files.get('settings.json').referenceDisplay?.id, 2);
  assert.deepEqual(t.pos('a'), before, 'existing pet stays on the original display');
});

test('dragging the basket within its display leaves the reference display unchanged', () => {
  const t = loadShiftDrag();
  t.settings.referenceDisplay = { id: 2 };
  t.drag('resting-basket', [{ x: -100, y: 0 }], false);
  assert.ok(t.pos('resting-basket').x < 1280);
  assert.equal(t.settings.referenceDisplay.id, 2);
});

test('dragging an ordinary pet across displays leaves the reference display unchanged', () => {
  const t = loadShiftDrag();
  t.drag('a', [{ x: 1300, y: 0 }], false);
  assert.ok(t.pos('a').x >= 1280);
  assert.equal(t.settings.referenceDisplay, undefined);
});

test('dragging an arranged basket across displays leaves the reference display unchanged', () => {
  const t = loadShiftDrag({ 'settings.json': { arrangeMode: true } });
  const basket = 'resting-basket';
  t.drag(basket, [{ x: 400, y: 0 }], false, false);
  assert.ok(t.pos(basket).x >= 1280);
  t.ipc.emit('drag-end', { sender: { id: basket } }, true);
  t.flush();
  assert.equal(t.settings.referenceDisplay, undefined);
  assert.ok(t.pos(basket).x < 1280);
});

test('Shift-drag moves the pets and basket of the same display together and leaves the other display alone', () => {
  const t = loadShiftDrag();
  assert.ok(t.pets.has('resting-basket'));
  const before = Object.fromEntries(['a', 'b', 'c', 'resting-basket'].map((id) => [id, t.pos(id)]));
  t.drag('a', [{ x: -30, y: -20 }, { x: -60, y: -40 }], true);
  for (const id of ['a', 'b', 'resting-basket']) assert.deepEqual(t.pos(id), { x: before[id].x - 60, y: before[id].y - 40 });
  assert.deepEqual(t.pos('c'), before.c);
});

test('Shift-drag stops the whole group at the edge of the display and keeps its shape', () => {
  const t = loadShiftDrag();
  const before = { a: t.pos('a'), b: t.pos('b'), basket: t.pos('resting-basket') };
  t.drag('b', [{ x: -2000, y: 0 }], true);
  assert.deepEqual(t.pos('a'), { x: 0, y: before.a.y });
  assert.deepEqual(t.pos('b'), { x: before.b.x - before.a.x, y: before.b.y });
  assert.deepEqual(t.pos('resting-basket'), { x: before.basket.x - before.a.x, y: before.basket.y });
  assert.equal(t.pos('c').x >= 1280, true);
});

test('Shift-drag carries the whole group to the next display and keeps its shape', () => {
  const t = loadShiftDrag();
  const before = { a: t.pos('a'), b: t.pos('b'), basket: t.pos('resting-basket') };
  t.drag('a', [{ x: 600, y: 0 }, { x: 1300, y: 0 }], true);
  for (const name of Object.keys(before)) {
    const now = t.pos(name === 'basket' ? 'resting-basket' : name);
    assert.equal(now.x >= 1280 && now.x + 56 <= 2560, true, name);
    assert.equal(now.x - t.pos('a').x, before[name].x - before.a.x, name);
    assert.equal(now.y, before[name].y, name);
  }
  assert.equal(t.pos('c').x, 1500);
});

test('Shift-drag stops the group at the edge of the next display, which can be lower than the first one', () => {
  const t = loadShiftDrag({}, 600);
  const before = { a: t.pos('a'), b: t.pos('b'), basket: t.pos('resting-basket') };
  t.drag('a', [{ x: 1300, y: 0 }, { x: 5000, y: 0 }], true);
  const now = { a: t.pos('a'), b: t.pos('b'), basket: t.pos('resting-basket') };
  assert.equal(Math.max(...Object.values(now).map((p) => p.x)), 2560 - 56);
  assert.equal(Math.max(...Object.values(now).map((p) => p.y)), 600 - 68);
  for (const name of Object.keys(now)) {
    assert.equal(now[name].x - now.a.x, before[name].x - before.a.x, name);
    assert.equal(now[name].y - now.a.y, before[name].y - before.a.y, name);
  }
});

test('Shift-drag dropped on the next display saves the pets once and makes that display the home display', () => {
  const t = loadShiftDrag();
  t.writes.length = 0;
  t.drag('a', [{ x: 700, y: 0 }, { x: 1300, y: 0 }], true, false);
  assert.equal(t.writes.length, 0);
  t.ipc.emit('drag-end', { sender: { id: 'a' } }, true);
  assert.equal(t.writes.length, 1);
  assert.equal(t.writes[0].a.x, t.pos('a').x);
  assert.equal(t.files.get('settings.json').referenceDisplay.id, 2);
});

test('Shift-drag does not enter a display that is too small for the whole group; it stays on the last display that fits', () => {
  const t = loadShiftDrag({}, 300);
  const before = { a: t.pos('a'), b: t.pos('b'), basket: t.pos('resting-basket') };
  t.drag('a', [{ x: 1300, y: 0 }, { x: 1500, y: 0 }], true);
  for (const name of Object.keys(before)) {
    const now = t.pos(name === 'basket' ? 'resting-basket' : name);
    assert.equal(now.x < 1280, true, name);
    assert.equal(now.x - t.pos('a').x, before[name].x - before.a.x, name);
    assert.equal(now.y - t.pos('a').y, before[name].y - before.a.y, name);
  }
  assert.equal(t.files.get('settings.json')?.referenceDisplay, undefined);
});

test('Shift-drag inside a display other than the home display does not change the home display', () => {
  const t = loadShiftDrag();
  t.drag('c', [{ x: 40, y: 10 }], true);
  assert.equal(t.pos('c').x, 1540);
  assert.equal(t.pos('d').x, 1840);
  assert.equal(t.files.get('settings.json')?.referenceDisplay, undefined);
});

test('Shift-drag that ends on the same display leaves the home display alone', () => {
  const t = loadShiftDrag();
  t.drag('a', [{ x: -20, y: 0 }], true);
  assert.equal(t.files.get('settings.json')?.referenceDisplay, undefined);
});

test('Shift-drag saves every moved pet in one write when the drag ends', () => {
  const t = loadShiftDrag();
  t.writes.length = 0;
  t.drag('a', [{ x: -10, y: 0 }, { x: -20, y: 0 }, { x: -40, y: 0 }], true, false);
  assert.equal(t.writes.length, 0);
  t.ipc.emit('drag-end', { sender: { id: 'a' } }, true);
  assert.equal(t.writes.length, 1);
  assert.equal(t.writes[0].a.x, 60);
  assert.equal(t.writes[0].b.x, 360);
  assert.ok(t.writes[0]['resting-basket']);
});

test('Shift-drag closes the bubbles of the other pets but keeps the dragged pet open', () => {
  const t = loadShiftDrag();
  t.pets.get('a').open = true;
  t.pets.get('b').open = true;
  t.drag('a', [{ x: 20, y: 0 }], true);
  assert.equal(t.pets.get('a').open, true);
  assert.equal(t.pets.get('b').open, false);
});

test('an old settings file keeps a saved choice of the close-on-outside option and defaults to on', () => {
  assert.equal(loadPetRefresh('chick', {}, 800, { 'settings.json': { closeBubbleOnOutside: false } }).settings.closeBubbleOnOutside, false);
  assert.equal(loadPetRefresh('chick', {}, 800, { 'settings.json': { homeSeen: true } }).settings.closeBubbleOnOutside, true);
});

function openForBlur(option) {
  const t = loadShiftDrag(option === undefined ? {} : { 'settings.json': { closeBubbleOnOutside: option } });
  const pet = t.pets.get('a');
  pet.open = true;
  const sent = [];
  const send = pet.win.webContents.send;
  pet.win.webContents.send = (channel, data) => { sent.push({ channel, data }); return send(channel, data); };
  pet.win.ignoring = true;
  return { ...t, pet, sent, blur: (id = 'a') => { t.pets.get(id).win.events.emit('blur'); t.flush(); } };
}

test('losing focus closes the open bubble and sends the closed layout', () => {
  const t = openForBlur();
  t.blur();
  assert.equal(t.pet.open, false);
  assert.equal(t.pet.win.ignoring, false);
  assert.equal(t.sent.filter((m) => m.channel === 'layout').at(-1).data.open, false);
});

test('turning the option back on closes the bubbles that were opened while it was off', () => {
  const t = openForBlur(false);
  t.pets.get('b').open = true;
  const sessions = [...t.pets.values()].map((pet) => pet.session).filter(Boolean);
  t.settings.closeBubbleOnOutside = true;
  t.refreshPets(() => sessions);
  t.flush();
  assert.equal(t.pet.open, false);
  assert.equal(t.pets.get('b').open, false);
  assert.equal(t.pet.win.ignoring, false);
});

test('losing focus closes only the pet that lost it', () => {
  const t = openForBlur();
  t.pets.get('b').open = true;
  t.blur();
  assert.equal(t.pets.get('b').open, true);
});

test('with the option off, losing focus leaves bubbles open so several can stay', () => {
  const t = openForBlur(false);
  t.pets.get('b').open = true;
  t.blur();
  t.blur('b');
  assert.equal(t.pet.open, true);
  assert.equal(t.pets.get('b').open, true);
});

test('clicking the Home window keeps the open bubble', () => {
  const t = openForBlur();
  t.openHome();
  const home = t.getHome();
  home.focus();
  t.blur();
  assert.equal(t.pet.open, true);
  assert.equal(t.pet.win.ignoring, true);
});

test('a bubble kept open for Home closes when Home loses focus to something outside the app', () => {
  const t = openForBlur();
  t.pets.get('b').open = true;
  t.openHome();
  const home = t.getHome();
  home.focus();
  t.blur();
  home.focused = false;
  home.events.emit('blur');
  t.flush();
  assert.equal(t.pet.open, false);
  assert.equal(t.pets.get('b').open, false);
});

test('Home losing focus to a pet window keeps that pet bubble', () => {
  const t = openForBlur();
  t.openHome();
  const home = t.getHome();
  home.focus();
  t.blur();
  home.focused = false;
  t.pet.win.focused = true;
  home.events.emit('blur');
  t.flush();
  assert.equal(t.pet.open, true);
});

test('from Home to another pet closes the first bubble and keeps the one that got the focus', () => {
  const t = openForBlur();
  t.openHome();
  const home = t.getHome();
  home.focus();
  t.blur();
  home.focused = false;
  t.pets.get('b').open = true;
  t.pets.get('b').win.focused = true;
  home.events.emit('blur');
  t.flush();
  assert.equal(t.pet.open, false);
  assert.equal(t.pets.get('b').open, true);
});

test('a pet window removed right after its blur is not touched', () => {
  const t = openForBlur();
  t.pet.win.setIgnoreMouseEvents = () => { throw new Error('destroyed window used'); };
  t.pet.win.isDestroyed = () => true;
  t.pet.win.events.emit('blur');
  t.flush();
  assert.equal(t.pet.open, true);
});

test('losing focus does nothing for a closed bubble', () => {
  const t = openForBlur();
  t.pet.open = false;
  t.blur();
  assert.equal(t.sent.filter((m) => m.channel === 'layout').length, 0);
});

test('losing focus does not close the bubble of the pet being dragged', () => {
  const t = openForBlur();
  t.drag('a', [{ x: 10, y: 0 }], false, false);
  t.blur();
  assert.equal(t.pet.open, true);
  t.ipc.emit('drag-end', { sender: { id: 'a' } }, true);
  t.blur();
  assert.equal(t.pet.open, false);
});

test('dragging with Shift closes the other bubbles once and leaves the held pet open when it loses focus', () => {
  const t = openForBlur();
  t.pets.get('b').open = true;
  t.drag('a', [{ x: 20, y: 0 }], true, false);
  t.blur();
  assert.equal(t.pets.get('a').open, true);
  assert.equal(t.pets.get('b').open, false);
});

test('dragging without Shift moves one pet only, as before', () => {
  const t = loadShiftDrag();
  const before = { b: t.pos('b'), c: t.pos('c'), basket: t.pos('resting-basket') };
  t.writes.length = 0;
  t.drag('a', [{ x: 25, y: 10 }], false);
  assert.deepEqual(t.pos('a'), { x: 125, y: 310 });
  assert.deepEqual([t.pos('b'), t.pos('c'), t.pos('resting-basket')], [before.b, before.c, before.basket]);
  assert.equal(t.writes.length, 1);
  assert.equal(t.writes[0].a.x, 125);
  assert.equal(t.writes[0].b.x, 400);
});

test('a lone pet with Shift held drags like a normal drag', () => {
  const t = loadShiftDrag();
  t.drag('c', [{ x: 10, y: 10 }], true);
  assert.deepEqual(t.pos('c'), { x: 1510, y: 310 });
});

test('Shift groups pets in arrange mode too, and the drop puts them back on their arranged places without saving spots', () => {
  const t = loadShiftDrag({ 'settings.json': { arrangeMode: true } });
  const names = ['a', 'b', 'c', 'resting-basket'];
  const before = Object.fromEntries(names.map((id) => [id, t.pos(id)]));
  const event = { sender: { id: 'a' } };
  t.writes.length = 0;
  t.ipc.emit('drag-start', event, { x: 0, y: 0, shift: true });
  t.ipc.emit('drag-move', event, { x: -25, y: -10 });
  for (const id of names) assert.deepEqual(t.pos(id), { x: before[id].x - 25, y: before[id].y - 10 }, id);
  t.ipc.emit('drag-end', event, true);
  assert.deepEqual(t.writes.filter((w) => w.a), [], 'arranged pets save no spots of their own');
});

test('a pet that leaves during a Shift-drag drops out of the group without an error', () => {
  const t = loadShiftDrag();
  const now = Date.now();
  const list = (ids) => ids.map((id) => ({ id, tool: 'openbot', state: 'working', since: now }));
  const event = { sender: { id: 'a' } };
  t.ipc.emit('drag-start', event, { x: 0, y: 0, shift: true });
  t.ipc.emit('drag-move', event, { x: -10, y: 0 });
  t.refreshPets(() => list(['a', 'c']));
  assert.ok(!t.pets.has('b'));
  assert.doesNotThrow(() => t.ipc.emit('drag-move', event, { x: -30, y: 0 }));
  assert.equal(t.pos('a').x, 70);
  t.writes.length = 0;
  assert.doesNotThrow(() => t.ipc.emit('drag-end', event, true));
  assert.equal(t.writes.length, 1);
  assert.equal(t.writes[0].a.x, 70);
});

test('a new window with the same id is not moved or saved by the old group', () => {
  const t = loadShiftDrag();
  const now = Date.now();
  const list = (ids) => ids.map((id) => ({ id, tool: 'openbot', state: 'working', since: now }));
  const event = { sender: { id: 'a' } };
  t.ipc.emit('drag-start', event, { x: 0, y: 0, shift: true });
  t.ipc.emit('drag-move', event, { x: -10, y: 0 });
  const old = t.pets.get('b');
  t.refreshPets(() => list(['a', 'c']));
  t.refreshPets(() => list(['a', 'b', 'c']));
  const fresh = t.pets.get('b');
  assert.notEqual(fresh, old);
  const spot = { ...fresh.pos };
  t.ipc.emit('drag-move', event, { x: -30, y: 0 });
  assert.equal(fresh.pos.x, spot.x);
  assert.equal(fresh.pos.y, spot.y);
  t.writes.length = 0;
  t.ipc.emit('drag-end', event, true);
  assert.equal(t.writes[0].b.x, spot.x);
});

test('starting a Shift-drag leaves the windows of the other display untouched', () => {
  const t = loadShiftDrag();
  const bounds = [];
  t.pets.get('c').win.setBounds = (next) => bounds.push(next);
  t.drag('a', [{ x: -20, y: 0 }], true);
  assert.deepEqual(bounds, []);
});

test('a pet at the edge leaving mid-drag no longer limits the rest of the group', () => {
  const t = loadShiftDrag();
  const now = Date.now();
  const list = (ids) => ids.map((id) => ({ id, tool: 'openbot', state: 'working', since: now }));
  const event = { sender: { id: 'b' } };
  t.ipc.emit('drag-start', event, { x: 0, y: 0, shift: true });
  t.ipc.emit('drag-move', event, { x: -10, y: 0 });
  t.refreshPets(() => list(['b', 'c']));
  t.ipc.emit('drag-move', event, { x: -150, y: 0 });
  assert.equal(t.pets.get('b').pos.x, 250);
});

test('Home saves and resets one corner, and rejects invalid choices', () => {
  const t = loadPetRefresh('chick', {}, 800, { 'settings.json': { arrangeCorner: 'center' } });
  const get = t.homeHandlers.get('home:get');
  const set = t.homeHandlers.get('home:set');
  assert.equal(get().settings.arrangeCorner, 'bottom-right');
  for (const corner of ['bottom-left', 'top-right', 'top-left', 'bottom-right', 'top-left']) {
    const result = set({}, 'arrangeCorner', corner);
    assert.equal(result.error, null);
    assert.equal(result.settings.arrangeCorner, corner);
    assert.equal(t.files.get('settings.json').arrangeCorner, corner);
  }
  assert.ok(set({}, 'arrangeCorner', 'center').error);
  assert.equal(t.files.get('settings.json').arrangeCorner, 'top-left');
  assert.equal(set({}, 'resetSettings', true).settings.arrangeCorner, 'bottom-right');
  assert.equal(t.files.get('settings.json').arrangeCorner, 'bottom-right');
});

test('in free mode changing the corner affects new placements and preserves saved placements', () => {
  const saved = { x: 200, y: 300 };
  const t = loadPetRefresh('chick', { old: saved }, 800);
  const session = (id, state = 'working', minutesAgo = 0) =>
    ({ id, tool: 'openbot', state, since: t.clock.now - minutesAgo * 60_000 });
  const list = [session('old')];
  t.setSessions(list);
  t.refreshPets(() => list);
  t.homeHandlers.get('home:set')({}, 'arrangeCorner', 'top-left');
  list.push(session('new'), session('rest', 'idle', 30));
  t.refreshPets(() => list);
  const pos = (id) => ({ ...t.pets.get(id).pos });
  assert.deepEqual(pos('old'), saved);
  assert.deepEqual(pos('resting-basket'), { x: 8, y: 8 });
  assert.deepEqual(pos('new'), { x: 104, y: 8 }, 'the basket reserves the first overlapping spot');
  t.homeHandlers.get('home:set')({}, 'arrangeCorner', 'bottom-left');
  assert.deepEqual(pos('old'), saved);
  assert.deepEqual(pos('resting-basket'), { x: 8, y: 8 });
  assert.deepEqual(pos('new'), { x: 104, y: 8 });
});

test('an arranged corner follows F8 and Shift-drag, and a corner change waits for the drop', () => {
  const t = loadShiftDrag({ 'settings.json': { arrangeMode: true, arrangeCorner: 'top-left', arrangeShape: 'tower' } }, 680);
  const basket = 'resting-basket';
  assert.deepEqual(t.pos(basket), { x: 8, y: 8 });
  t.pets.get('a').win.webContents.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'F8' });
  t.flush();
  assert.equal(t.settings.referenceDisplay.id, 2);
  assert.deepEqual(t.pos(basket), { x: 1288, y: 8 });
  t.drag('a', [{ x: -1300, y: 0 }], true, false);
  const duringDrag = t.pos(basket);
  t.homeHandlers.get('home:set')({}, 'arrangeCorner', 'bottom-left');
  t.flush();
  assert.deepEqual(t.pos(basket), duringDrag);
  t.ipc.emit('drag-end', { sender: { id: 'a' } }, true);
  t.flush();
  assert.equal(t.settings.referenceDisplay.id, 1);
  assert.deepEqual(t.pos(basket), { x: 8, y: 724 });
});

test('a basket moved alone keeps its free position and selects the display for new pets and arranging', () => {
  const t = loadShiftDrag();
  const basket = 'resting-basket';
  t.homeHandlers.get('home:set')({}, 'arrangeCorner', 'top-left');
  t.drag(basket, [{ x: 400, y: 0 }], false);
  const dropped = t.pos(basket);
  assert.equal(t.settings.referenceDisplay.id, 2);
  const sessions = [...t.pets.values()].flatMap((pet) => pet.id === basket ? pet.session.resting : [pet.session]);
  sessions.push({ id: 'new', tool: 'openbot', state: 'working', since: t.clock.now });
  t.setSessions(sessions);
  t.refreshPets(() => sessions);
  assert.deepEqual(t.pos('new'), { x: 1320, y: 8 });
  assert.deepEqual(t.pos(basket), dropped);
  t.homeHandlers.get('home:set')({}, 'arrangeMode', true);
  t.flush();
  assert.deepEqual(t.pos(basket), { x: 1288, y: 8 });
});

test('Home reports the arrangement in use while the saved mode waits for a pet drag', () => {
  const t = loadShiftDrag();
  t.drag('a', [], false, false);
  const result = t.homeHandlers.get('home:set')({}, 'arrangeMode', true);
  assert.equal(result.settings.arrangeMode, true);
  assert.equal(t.files.get('settings.json').arrangeMode, true);
  assert.equal(result.appliedArrangeMode, false);
  t.ipc.emit('drag-end', { sender: { id: 'a' } }, true);
  assert.equal(t.homeHandlers.get('home:get')().appliedArrangeMode, true);
});

test('a new pet waits for an arranged spot when enabling arrangement during a drag', () => {
  const t = loadShiftDrag();
  t.drag('a', [], false, false);
  t.homeHandlers.get('home:set')({}, 'arrangeMode', true);
  const sessions = [...t.pets.values()].flatMap(({ id, session }) => id === 'resting-basket' ? session.resting : [session]);
  sessions.push({ id: 'new', tool: 'openbot', state: 'working', since: t.clock.now });
  t.setSessions(sessions);
  t.tick();
  assert.equal(t.pets.has('new'), false);
  t.ipc.emit('drag-end', { sender: { id: 'a' } }, true);
  const spot = t.files.get('arranged-positions.json').new;
  assert.ok(spot);
  assert.deepEqual(t.pos('new'), { ...spot });
  assert.equal(t.files.get('positions.json').new, undefined);
});
