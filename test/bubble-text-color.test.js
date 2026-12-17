const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { dirname } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const BubbleText = require('../src/core/bubble-text');
const { DISPLAY_DEFAULTS, displaySettings, validDisplaySetting } = require('../src/core/display-settings');
const { createHomeSettings } = require('../src/main/home-settings');

const read = (file) => readFileSync(require.resolve(`../${file}`), 'utf8');

test('light text applies at 40% or less and never above: auto follows the Windows theme, dark and light are forced', () => {
  assert.equal(BubbleText.LIGHT_MAX, 40);
  for (const opacity of [0, 1, 20, 30, 40]) {
    assert.equal(BubbleText.useLightText('auto', opacity, true), true, `auto dark ${opacity}`);
    assert.equal(BubbleText.useLightText('auto', opacity, false), false, `auto light ${opacity}`);
    assert.equal(BubbleText.useLightText('light', opacity, false), true, `light ${opacity}`);
    assert.equal(BubbleText.useLightText('dark', opacity, true), false, `dark ${opacity}`);
  }
  // 41% and the default 88% keep the normal text colour, whatever was chosen
  for (const opacity of [41, 50, 88, 100]) {
    for (const mode of BubbleText.MODES) for (const dark of [true, false]) {
      assert.equal(BubbleText.useLightText(mode, opacity, dark), false, `${mode} ${dark} ${opacity}`);
    }
  }
  assert.equal(BubbleText.useLightText('light', undefined, true), false);
  assert.equal(BubbleText.useLightText('light', NaN, true), false);
});

test('bubbleTextColor: default auto, three valid values, everything else is refused', () => {
  assert.equal(DISPLAY_DEFAULTS.bubbleTextColor, 'auto');
  for (const ok of ['auto', 'dark', 'light']) assert.equal(validDisplaySetting('bubbleTextColor', ok), true, ok);
  for (const bad of ['', 'Light', 'white', 1, 0, null, undefined, true, {}, ['light']]) {
    assert.equal(validDisplaySetting('bubbleTextColor', bad), false, String(bad));
  }
  assert.equal(displaySettings({}).bubbleTextColor, 'auto');                         // an old settings file without the key
  assert.equal(displaySettings({ bubbleOpacity: 10 }).bubbleTextColor, 'auto');
  assert.equal(displaySettings({ bubbleTextColor: 'light' }).bubbleTextColor, 'light');
  assert.equal(displaySettings({ bubbleTextColor: 'neon' }).bubbleTextColor, 'auto'); // a damaged value falls back
});

test('the home settings save bubbleTextColor, refuse bad values and reset it to auto', () => {
  const settings = { ...DISPLAY_DEFAULTS, animals: {}, providers: {} };
  const saved = [];
  const update = createHomeSettings({
    settings, providerIds: [], hookProviders: {}, saveSettings: (data) => { saved.push(data); return true; },
    setOpenAtLogin() {}, refresh() {},
  });
  assert.ok(update('bubbleTextColor', 'neon'));
  assert.ok(update('bubbleTextColor', 1));
  assert.ok(update('bubbleTextColor', null));
  assert.equal(saved.length, 0);
  assert.equal(update('bubbleTextColor', 'light'), null);
  assert.equal(settings.bubbleTextColor, 'light');
  assert.equal(saved.at(-1).bubbleTextColor, 'light');
  update('resetSettings', true);
  assert.equal(settings.bubbleTextColor, 'auto');
});

// main.js with a fake Windows theme and fake pet windows that remember what they were sent
function loadMain(savedSettings = {}) {
  const files = new Map(Object.entries({ 'positions.json': {}, 'settings.json': savedSettings }));
  const timers = [];
  const clock = { now: Date.now() };
  const flush = () => { while (timers.length) { clock.now += 16; timers.shift()(); } };
  const filename = require.resolve('../src/main/main.js');
  const requireMain = createRequire(filename);
  const display = { workArea: { x: 0, y: 0, width: 1280, height: 800 } };
  const nativeTheme = Object.assign(new EventEmitter(), { shouldUseDarkColors: false });
  const electron = {
    app: { requestSingleInstanceLock: () => false, quit() {}, on() {}, getPath: () => '.', getVersion: () => 'test' },
    nativeTheme,
    ipcMain: Object.assign(new EventEmitter(), { handle() {} }),
    screen: Object.assign(new EventEmitter(), { getPrimaryDisplay: () => display, getDisplayNearestPoint: () => display }),
    BrowserWindow: class {
      sent = [];
      events = new EventEmitter();
      on(event, handler) { this.events.on(event, handler); return this; }
      webContents = Object.assign(new EventEmitter(), { send: (channel, data) => this.sent.push({ channel, data }) });
      setBounds() {}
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
    ({ refreshPets, pets, settings });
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
  const list = [{ id: 'a', state: 'working', since: clock.now, tool: 'openbot' }];
  main.refreshPets(() => list);
  for (const pet of main.pets.values()) pet.win.webContents.emit('did-finish-load');
  flush();
  const lastSettings = () => main.pets.get('a').win.sent.filter((m) => m.channel === 'pet:settings').at(-1).data;
  return { main, nativeTheme, lastSettings, apply: () => { main.refreshPets(() => list); flush(); } };
}

test('the pet window gets the chosen mode and the Windows theme, and follows both changes at once', () => {
  const { main, nativeTheme, lastSettings, apply } = loadMain({});
  assert.equal(lastSettings().bubbleTextColor, 'auto');
  assert.equal(lastSettings().systemDark, false);
  // Windows switches to dark mode: no restart, the pet window hears about it
  nativeTheme.shouldUseDarkColors = true;
  nativeTheme.emit('updated');
  assert.equal(lastSettings().systemDark, true);
  nativeTheme.shouldUseDarkColors = false;
  nativeTheme.emit('updated');
  assert.equal(lastSettings().systemDark, false);
  // the home setting changes
  main.settings.bubbleTextColor = 'light';
  apply();
  assert.equal(lastSettings().bubbleTextColor, 'light');
});

test('an old settings file without the key starts on auto', () => {
  const { lastSettings } = loadMain({ bubbleOpacity: 20 });
  assert.equal(lastSettings().bubbleTextColor, 'auto');
  assert.equal(lastSettings().bubbleOpacity, 20);
  const bad = loadMain({ bubbleTextColor: 'neon' });
  assert.equal(bad.lastSettings().bubbleTextColor, 'auto');
});

test('wiring: pet renderer, home page and style use the light text without outline or shadow', () => {
  const petJs = read('src/renderer/pet/app.js');
  const petHtml = read('src/renderer/pet/index.html');
  const css = read('src/renderer/pet/style.css');
  const homeHtml = read('src/renderer/home/home.html');
  const homeJs = read('src/renderer/home/home.js');
  const main = read('src/main/main.js');
  assert.match(petHtml, /<script src="\.\.\/\.\.\/core\/bubble-text\.js"><\/script>/);
  assert.match(petJs, /classList\.toggle\('lt', BubbleText\.useLightText\(textMode, bubbleA, systemDark\)\)/);
  assert.match(petJs, /v\.bubbleTextColor/);
  assert.match(petJs, /typeof v\.systemDark === 'boolean'/);
  assert.match(css, /html\.lt \{[^}]*--text: #fff4ea/);
  assert.match(css, /\.lt \.chip\.run \{[^}]*background: rgba\(217, 105, 58, \.42\)/);
  assert.ok(!/text-shadow|text-stroke/.test(css), 'no outline or shadow on the text');
  assert.match(main, /bubbleTextColor: settings\.bubbleTextColor/);
  assert.match(main, /systemDark: Boolean\(nativeTheme && nativeTheme\.shouldUseDarkColors\)/);
  assert.match(main, /nativeTheme\.on\('updated'/);
  assert.match(homeHtml, /name="bubbleTextColor" value="auto"[\s\S]*value="dark"[\s\S]*value="light"/);
  assert.match(homeHtml, /<script src="\.\.\/\.\.\/core\/bubble-text\.js"><\/script>/);
  assert.match(homeHtml, /배경 불투명도 40% 이하에서만 적용/);
  assert.match(homeHtml, /'밝게'를 고르면 글자가 안 읽혀요/);
  assert.match(homeJs, /change\('bubbleTextColor'/);
  assert.match(homeJs, /BubbleText\.useLightText\(previewMode, previewOpacity, darkTheme\.matches\)/);
});

test('초기화 확인창의 되돌리는 항목에 말풍선 글자색이 들어 있다', () => {
  const html = read('src/renderer/home/home.html');
  assert.match(html, /<p><b>되돌려요<\/b>[^<]*말풍선 글자색/);
});
