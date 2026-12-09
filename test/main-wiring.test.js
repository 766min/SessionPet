const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { startApp } = require('../src/main/startup');
const { createHomeSettings } = require('../src/main/home-settings');
const { registerHomeMessages, registerPetMessages } = require('../src/main/ipc');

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
