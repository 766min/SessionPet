// Desktop session pets: one pixel pet per session (by default Claude Code = cat, Codex = hamster,
// OpenBot teammate = rabbit; the user can pick another animal per LLM on the home screen;
// the table lives in src/core/skins.js), each in its own
// transparent, always-on-top window. A cat appears when a session opens and leaves
// when it closes. Each cat gets its own color and its own speech bubble.
const { app, BrowserWindow, ipcMain, screen, Menu, Tray, nativeImage, shell, nativeTheme } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { readDesktopSessions, readPlanLimits } = require('../providers');
const { openBotDatabasePath } = require('../providers/openbot');
const { startApp } = require('./startup');
const { createHomeSettings } = require('./home-settings');
const { registerHomeMessages, registerPetMessages } = require('./ipc');
const { pickMembers, moveGroup, fitsArea } = require('../core/group-drag');
const { shouldCloseOnBlur } = require('../core/bubble-close');
const {
  HOOK_PROVIDERS, hookRoot, configPath, hookEnabled, configureHook,
  updateHookScript, hookPromptsEnabled, setHookPrompts,
} = require('../providers/hooks/setup');
const { cleanHookLogs } = require('../providers/hooks/reader');
const { isRecentSession, partitionSessions, REST_AFTER_MS } = require('../core/session-policy');
const { DISPLAY_DEFAULTS, displaySettings } = require('../core/display-settings');
const {
  petSize, rescaleAtFeet, basketPosition, mirrorPlacement, clampToWorkArea, overlaps, arrangePets,
} = require('../core/pet-placement');
const { orderDisplays, nextDisplay, mapToArea, referenceOf, resolveReference } = require('../core/display-order');

const DEMO = process.argv.includes('--demo');
const SHOT = (process.argv.find((x) => x.startsWith('--shot=')) || '').slice(7);
// the demo keeps its own settings and spots, so it never changes the real app's settings
if (DEMO) app.setPath('userData', path.join(app.getPath('temp'), 'SessionPet-demo'));
const DEMO_START = Date.now();
const OPEN_W = 340, OPEN_H = 460;   // window size while the bubble is open, with the pet at 100%
const BASE_PET_H = petSize().height;
// pet window, gap and row step at the size picked in settings
const cat = (scale = settings.petScale) => petSize(scale);
// the bubble keeps its room when the pet grows: the open window gets taller by the same amount
const openHeight = (scale = settings.petScale) => OPEN_H + Math.max(0, petSize(scale).height - BASE_PET_H);
// Tools differ only by skin; the one table lives in src/core/skins.js.
const Skins = require('../core/skins');
const { pickSkin } = require('../core/skin-order');
const { takenAnimals, settleAnimals } = require('../core/animal-pick');
const toolName = (tool) => Skins.tool(tool).name;
const BASKET_ID = 'resting-basket';
const posFile = () => path.join(app.getPath('userData'), 'positions.json');
const rowFile = () => path.join(app.getPath('userData'), 'arranged-positions.json');
const cfgFile = () => path.join(app.getPath('userData'), 'settings.json');
const openBotFile = () => openBotDatabasePath(app.getPath('appData'));
const hooksSupported = process.platform === 'win32';
const hookDirectory = () => hookRoot(app.getPath('userData'));

// LLMs a user can register on the home screen: only where their records live; name and skin come from skins.js
const PROVIDERS = [
  { id: 'claude-code', dir: () => path.join(os.homedir(), '.claude'), probe: (d) => path.join(d, 'projects'), url: 'https://code.claude.com/docs' },
  { id: 'codex', dir: () => path.join(os.homedir(), '.codex'), probe: (d) => path.join(d, 'sessions'), url: 'https://github.com/openai/codex' },
  { id: 'openbot', dir: () => path.dirname(openBotFile()), probe: openBotFile, url: null },
  ...Object.entries(hooksSupported ? HOOK_PROVIDERS : {}).map(([id, { url }]) => ({
    id, url, dir: () => path.dirname(configPath(id)), probe: () => configPath(id),
  })),
].map((p) => ({ ...p, name: Skins.tool(p.id).name }));
const providerIds = PROVIDERS.map((p) => p.id);

const menuPets = new Set(); // pets whose right-click menu is showing: the menu may take focus, which is not an outside click
const pets = new Map(); // sessionId -> { win, pos, palette, open, session }
// settings.animals: the animal the user picked per LLM on the home screen ({ [toolId]: animal })
let settings = { ...DISPLAY_DEFAULTS, providers: {}, animals: {} }, positions = {}, tray = null, drag = null;
let arrangedPositions = {}, appliedArrangeMode = false, appliedArrangeShape = 'row';
let appliedArrangeCorner = DISPLAY_DEFAULTS.arrangeCorner;
let startupSkins = new Map();
let appliedSettings = { ...DISPLAY_DEFAULTS };
let motionTimer, displayTimer;
const motions = new Map();
let homeWin = null, lastAll = [];
let hookSetupError = null, lastHookCleanup = 0;
const enabled = (id) => Object.hasOwn(HOOK_PROVIDERS, id)
  ? hooksSupported && hookEnabled(id, hookDirectory()) : settings.providers[id] !== false;
const animalOf = (tool) => Skins.animalFor(tool, settings.animals);
const found = (p) => fs.existsSync(p.probe(p.dir()));
// only LLMs that are switched on and found hold an animal; the rest leave theirs free for others
const activeIds = () => PROVIDERS.filter((p) => enabled(p.id) && found(p)).map((p) => p.id);

function load(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function save(file, data) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(data), { flag: 'wx' });
    fs.renameSync(temp, file);
    return true;
  } catch {
    try { fs.rmSync(temp, { force: true }); } catch {}
    return false;
  }
}
// The display new pets appear on: the one last chosen (saved in settings.json), or the primary one
// when none was chosen or the chosen one is not connected right now.
function referenceDisplay() {
  const primary = screen.getPrimaryDisplay();
  return settings.referenceDisplay ? resolveReference(screen.getAllDisplays(), settings.referenceDisplay, primary) : primary;
}
const referenceArea = () => referenceDisplay().workArea;

function clampCat(p, point = { x: Math.round(p.x + cat().width / 2), y: Math.round(p.y + cat().height / 2) }) {
  const a = screen.getDisplayNearestPoint(point).workArea;
  return { ...clampToWorkArea(p, a, settings.petScale), a };
}

// keep the cat where the user put it; when open, grow the window around it so the bubble fits on screen
function layout(pet, point) {
  const c = clampCat(pet.pos, point); pet.pos = { x: c.x, y: c.y };
  const { width: CAT_W, height: CAT_H } = cat(), OPEN_HEIGHT = openHeight();
  let b, l;
  if (!pet.open) {
    b = { x: c.x, y: c.y, width: CAT_W, height: CAT_H };
    l = { catLeft: 0, catTop: 0, dir: 'up', W: CAT_W, H: CAT_H, visH: CAT_H };
  } else {
    const a = c.a;
    const width = Math.min(OPEN_W, a.width);
    const wx = Math.min(Math.max(Math.round(c.x + CAT_W / 2 - width / 2), a.x), a.x + a.width - width);
    const upRoom = c.y - a.y;
    const downRoom = a.y + a.height - (c.y + CAT_H);
    const up = upRoom >= OPEN_HEIGHT - CAT_H || upRoom > downRoom;
    const wy = up ? Math.max(a.y, c.y - (OPEN_HEIGHT - CAT_H)) : c.y;
    b = { x: wx, y: wy, width, height: OPEN_HEIGHT };
    const visH = up ? OPEN_HEIGHT : Math.min(OPEN_HEIGHT, a.y + a.height - wy);
    l = { catLeft: c.x - wx, catTop: c.y - wy, dir: up ? 'up' : 'down', W: width, H: OPEN_HEIGHT, visH };
  }
  pet.win.setBounds(b);
  pet.win.webContents.send('layout', { ...l, CAT_W, CAT_H, open: pet.open });
}

function savedSpot(id) {
  const spot = positions[id];
  return Number.isFinite(spot?.x) && Number.isFinite(spot?.y) ? spot : null;
}

function freeSpot(taken) {
  const area = referenceArea();
  const scale = settings.petScale;
  const { width, height, step } = cat();
  const first = clampToWorkArea({ x: area.x + area.width - width - 40, y: area.y + area.height - height - 8 }, area, scale);
  const corner = drag ? appliedArrangeCorner : settings.arrangeCorner;
  for (let y = first.y; y >= area.y; y -= height) {
    for (let x = first.x; x >= area.x; x -= step) {
      const pos = mirrorPlacement({ x, y }, area, scale, corner);
      if (!taken.some((spot) => overlaps(spot, pos, settings.petScale))) return pos;
    }
  }
  return mirrorPlacement(first, area, scale, corner);
}

function freePlacement(id, taken, visible = []) {
  const corner = drag ? appliedArrangeCorner : settings.arrangeCorner;
  const fallbackBasket = basketPosition(referenceArea(), settings.petScale, corner);
  const saved = savedSpot(id);
  const spot = saved && clampCat(saved);
  if (id === BASKET_ID) return spot || fallbackBasket;
  if (spot && sameSpot(spot, saved)) return spot;
  const basket = savedSpot(BASKET_ID);
  const reserved = [...taken, basket ? clampCat(basket) : fallbackBasket];
  if (spot) {
    // A pet displaced by a display change must also avoid saved spots restored later.
    for (const other of visible) {
      const savedOther = savedSpot(other.id);
      if (savedOther && sameSpot(clampCat(savedOther), savedOther)) reserved.push(savedOther);
    }
  }
  return spot && !reserved.some((other) => overlaps(other, spot, settings.petScale)) ? spot : freeSpot(reserved);
}

function movePets() {
  const now = performance.now();
  for (const [pet, { from, to, at }] of motions) {
    const t = Math.min(1, (now - at) / 160);
    const ease = 1 - (1 - t) ** 3;
    pet.pos = {
      x: Math.round(from.x + (to.x - from.x) * ease),
      y: Math.round(from.y + (to.y - from.y) * ease),
    };
    // The window keeps its size and renderer while it moves.
    pet.win.setBounds({ ...pet.pos, width: cat().width, height: cat().height });
    if (t === 1) motions.delete(pet);
  }
  if (motions.size) motionTimer = setTimeout(movePets, 16);
  else motionTimer = undefined;
}

const sameSpot = (a, b) => a?.x === b?.x && a?.y === b?.y;

function placePet(pet, target, close = false) {
  if (drag?.p === pet) return;
  const motion = motions.get(pet);
  const canRecover = process.platform === 'win32' && pet.ready;
  const minimized = canRecover && pet.win.isMinimized();
  const recover = minimized || (canRecover && !pet.win.isVisible());
  if (!target && !recover) return;
  target ??= motion?.to ?? pet.pos;
  if (!recover && !close && sameSpot(motion?.to ?? pet.pos, target)) return;
  motions.delete(pet);
  const wasOpen = pet.open;
  pet.open = false;
  if (wasOpen) pet.win.setIgnoreMouseEvents(false);
  const { a } = clampCat(pet.pos);
  const animate = !recover && pet.ready && !sameSpot(pet.pos, target)
    && sameSpot(clampToWorkArea(pet.pos, a, settings.petScale), pet.pos) && sameSpot(clampToWorkArea(target, a, settings.petScale), target);
  if (!animate) pet.pos = { x: target.x, y: target.y };
  if (pet.ready) layout(pet);
  // Windows can restore a minimized window to its previous native bounds.
  // Reapply the layout in the same turn, without activating the window.
  if (recover) pet.win.showInactive();
  if (minimized) layout(pet);
  if (!animate) return;
  motions.set(pet, { from: pet.pos, to: target, at: performance.now() });
  motionTimer ??= setTimeout(movePets, 16);
}

function saveRow(targets) {
  if (JSON.stringify(arrangedPositions) === JSON.stringify(targets)) return;
  if (DEMO || SHOT || save(rowFile(), targets)) arrangedPositions = targets;
}

// An open bubble closes when its window loses focus: a click on another app, the desktop or another pet.
// The window is transparent and click-through outside the pet and the bubble, so losing focus is the only sign of such a click.
// Clicking the Home window also blurs the pet window, but Home is part of the app: the bubble stays so settings can be checked on it.
// The new focus is only known a moment after the blur, so the decision waits one tick.
const homeFocused = () => Boolean(homeWin && !homeWin.isDestroyed() && homeWin.isFocused());
const alive = (pet) => pets.get(pet.id) === pet && !pet.win.isDestroyed();

function closeBubbleOnBlur(pet) {
  if (!alive(pet) || homeFocused()) return;
  if (!shouldCloseOnBlur({ enabled: settings.closeBubbleOnOutside, open: pet.open, dragging: drag?.p === pet, menuOpen: menuPets.has(pet) })) return;
  pet.open = false;
  pet.win.setIgnoreMouseEvents(false);
  if (pet.ready) layout(pet);
}

function sendAppearance(pet) {
  pet.win.webContents.send('pet:settings', {
    bubbleOpacity: settings.bubbleOpacity,
    textSize: settings.textSize,
    petScale: settings.petScale,
    bubbleTextColor: settings.bubbleTextColor,
    systemDark: Boolean(nativeTheme && nativeTheme.shouldUseDarkColors),
  });
}

function alwaysOnTop(pet) {
  return pet.id === BASKET_ID || settings.alwaysOnTop;
}

// A new size keeps each pet's feet where they were, pulls it onto the screen and stores the result.
function rescalePets(from, to) {
  // A pet standing in a stand-in spot (its saved spot is on a disconnected display) must not overwrite that saved spot.
  const atSavedSpot = new Set();
  for (const pet of pets.values()) {
    const motion = motions.get(pet);
    if (motion) pet.pos = motion.to;
    motions.delete(pet);
    if (sameSpot(savedSpot(pet.id), pet.pos)) atSavedSpot.add(pet);
  }
  for (const [id, spot] of Object.entries(positions)) {
    if (savedSpot(id)) positions[id] = { ...spot, ...rescaleAtFeet(spot, from, to) };
  }
  for (const pet of pets.values()) {
    pet.pos = rescaleAtFeet(pet.pos, from, to);
    if (pet.ready) layout(pet); else pet.pos = clampCat(pet.pos);
    if (!appliedArrangeMode && !DEMO && !SHOT && atSavedSpot.has(pet)) savePetPlacement(pet);
  }
  if (!DEMO && !SHOT) save(posFile(), positions);
}

// F8: every pet and the basket go to the next display (left to right, last to first). The pressed pet's display
// is the starting point (in arrange mode, the display the row stands on). Free spots move with them and the new
// display is remembered, so turning arrange mode off or restarting does not send anyone back.
function moveToNextDisplay(source) {
  if (drag) return;
  const displays = screen.getAllDisplays();
  if (displays.length < 2) return;
  const at = (p) => screen.getDisplayNearestPoint({ x: Math.round(p.x + cat().width / 2), y: Math.round(p.y + cat().height / 2) });
  for (const pet of pets.values()) {
    const motion = motions.get(pet);
    if (motion) pet.pos = motion.to;
    motions.delete(pet);
  }
  const target = nextDisplay(displays, appliedArrangeMode ? referenceDisplay() : at(source.pos));
  if (!target) return;
  const to = target.workArea;
  const moved = new Map();
  for (const pet of pets.values()) {
    if (!appliedArrangeMode) moved.set(pet, { atSpot: sameSpot(savedSpot(pet.id), pet.pos), pos: mapToArea(pet.pos, at(pet.pos).workArea, to, settings.petScale) });
    if (pet.open) {
      pet.open = false;
      pet.win.setIgnoreMouseEvents(false);
    }
  }
  for (const [id, spot] of Object.entries(positions)) {
    if (savedSpot(id)) positions[id] = { ...spot, ...mapToArea(spot, at(spot).workArea, to, settings.petScale) };
  }
  settings.referenceDisplay = referenceOf(target);
  if (!DEMO && !SHOT) save(cfgFile(), settings);
  for (const [pet, { atSpot, pos }] of moved) {
    pet.pos = pos;
    if (pet.ready) layout(pet);
    if (atSpot && positions[pet.id]) positions[pet.id] = { ...positions[pet.id], x: pet.pos.x, y: pet.pos.y };
  }
  if (!DEMO && !SHOT) save(posFile(), positions);
  // arrange mode: the row is laid out again on the new display
  if (appliedArrangeMode) {
    for (const pet of pets.values()) if (pet.ready) layout(pet);
    tick();
  }
}

function applyWindowSettings() {
  const changedAppearance = settings.bubbleOpacity !== appliedSettings.bubbleOpacity || settings.textSize !== appliedSettings.textSize
    || settings.bubbleTextColor !== appliedSettings.bubbleTextColor || settings.petScale !== appliedSettings.petScale;
  const changedLayer = settings.alwaysOnTop !== appliedSettings.alwaysOnTop;
  if (settings.petScale !== appliedSettings.petScale) rescalePets(appliedSettings.petScale, settings.petScale);
  // turned back on: bubbles opened while it was off never get a blur, so close them now to return to one at a time
  const turnedOn = settings.closeBubbleOnOutside === true && appliedSettings.closeBubbleOnOutside === false;
  for (const pet of pets.values()) {
    if (turnedOn && pet.open) { pet.open = false; pet.win.setIgnoreMouseEvents(false); if (pet.ready) layout(pet); }
    if (changedLayer && pet.id !== BASKET_ID) pet.win.setAlwaysOnTop(alwaysOnTop(pet), 'floating');
    if (changedAppearance && pet.ready) sendAppearance(pet);
  }
  appliedSettings = displaySettings(settings);
}

function savePetPlacement(pet, target = pet.pos, write = true) {
  delete positions[pet.id];
  positions[pet.id] = { x: target.x, y: target.y, animal: pet.animal, palette: pet.palette };
  const basket = positions[BASKET_ID];
  positions = Object.fromEntries(Object.entries(positions).filter(([id]) => id !== BASKET_ID).slice(-40));
  if (basket) positions[BASKET_ID] = basket;
  if (write) save(posFile(), positions);
}

function createPet(s, target) {
  const animal = s.id === BASKET_ID ? 'basket' : s.animal || animalOf(s.tool);
  const palette = s.palette || 'default';
  const win = new BrowserWindow({
    width: cat().width, height: cat().height, transparent: true, frame: false, resizable: false, hasShadow: false, show: false,
    alwaysOnTop: alwaysOnTop(s), skipTaskbar: true, maximizable: false, fullscreenable: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'pet.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(alwaysOnTop(s), 'floating');
  win.setVisibleOnAllWorkspaces(true);
  const { x, y } = target ?? freePlacement(s.id, [...pets.values()].map((pet) => pet.pos));
  const pet = { id: s.id, win, animal, palette, open: false, session: s, pos: { x, y }, ready: false };
  pets.set(s.id, pet);
  if (!settings.arrangeMode && !DEMO && !SHOT) savePetPlacement(pet, savedSpot(pet.id) ?? pet.pos);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'pet', 'index.html'), { query: { animal, palette } });
  // F8 is read only while this window has the keyboard focus (no global shortcut): in other apps F8 stays theirs.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F8' || input.isAutoRepeat) return;
    if (input.shift || input.control || input.alt || input.meta) return;
    event.preventDefault();
    moveToNextDisplay(pet);
  });
  win.on('closed', () => {
    // A window closed by Windows is no longer usable. The next refresh can recreate it.
    if (pets.get(pet.id) !== pet) return;
    pets.delete(pet.id);
    motions.delete(pet);
    if (drag?.p === pet) drag = null;
    if (pet.id !== BASKET_ID) startupSkins.set(pet.id, { animal: pet.animal, palette: pet.palette });
  });
  win.on('blur', () => setTimeout(() => closeBubbleOnBlur(pet), 0));
  win.webContents.on('did-finish-load', () => {
    pet.ready = true;
    layout(pet);
    sendAppearance(pet);
    send(pet);
    win.showInactive();
  });
  return pet;
}

function send(pet) {
  if (pet.win.isDestroyed()) return;
  pet.win.webContents.send('session', { ...pet.session, animal: pet.animal, toolName: toolName(pet.session.tool) });
}

function demoSessions() {
  const now = Date.now(), m = 60000;
  return [
    { id: 'd1', tool: 'claude-code', title: '로그인 버그 고치기', project: 'shop-web', cwd: 'C:\\work\\shop-web', state: 'working', branch: 'fix/login-refresh', model: 'claude-opus-5-5', since: now - 12 * m, activity: 'auth.ts 수정 중', prompt: '로그인한 뒤 새로고침하면 로그인이 풀리는 버그 고쳐줘. 테스트도 같이 돌려줘', progress: { done: 3, total: 5, current: '테스트 실행 중' }, note: '새로고침할 때 토큰을 저장소에서 다시 읽지 않는 게 원인이었어요. auth.ts를 고친 뒤 테스트를 돌려 볼게요.', steps: [{ kind: '메모리', text: 'Reading CLAUDE.md' }, { kind: '수정', text: 'Editing auth.ts' }, { kind: '명령', text: 'Running npm test' }], current: { kind: '생각', text: 'Reviewing results' } },
    { id: 'd2', tool: 'claude-code', title: 'README 정리', project: 'voice-mail-miniagent', cwd: 'C:\\work\\voice-mail-miniagent', state: 'waiting', waitingFor: 'input needed', branch: 'docs/readme-windows', model: 'claude-sonnet-5-5', since: now - 3 * m, activity: 'README.md 수정 중', prompt: 'README 설치 방법을 윈도우 기준으로 다시 써줘. PowerShell 명령으로 바꾸고, 파이썬 버전 확인하는 단계도 넣어줘', progress: null, note: null, steps: [{ kind: '웹', text: 'Opening docs.python.org' }, { kind: 'MCP', text: 'github · get file contents' }], current: { kind: 'MCP', text: 'github · get file contents' } },
    { id: 'd3', tool: 'claude-code', title: '데이터 분석 노트북', project: 'rag-study', cwd: 'C:\\work\\rag-study', state: 'idle', since: now - 41 * m, activity: null, prompt: '결과 그래프 그려줘', progress: { done: 4, total: 4, current: null }, note: '월별 정확도 그래프를 results.png로 저장했어요.', steps: [] },
    { id: 'd4', tool: 'codex', title: 'API 응답 속도 개선', project: 'shop-api', cwd: 'C:\\work\\shop-api', state: 'working', branch: 'perf/orders-query', model: 'gpt-6.2-sol', since: now - 7 * m, prompt: '주문 목록 API가 느린데 원인 찾아서 고쳐줘', note: 'N+1 쿼리가 원인이라 주문 조회를 한 번에 묶는 중이에요.', steps: [{ kind: '서버', text: 'Checking the query plan with psql' }, { kind: '수정', text: 'Editing orders.py' }], current: { kind: '수정', text: 'Editing orders.py' }, progress: { done: 1, total: 3, current: '쿼리 묶기' } },
    { id: 'd5', tool: 'openbot', title: 'BackEnd', project: 'backend-agent', cwd: 'C:\\work\\backend-agent', state: 'working', since: now - 2 * m, prompt: '세션 상태를 읽는 코드 검토해줘', note: null, steps: [{ kind: 'MCP', text: 'openbot · channel history' }, { kind: '메모리', text: 'openbot · search memories' }], current: { kind: '메모리', text: 'openbot · search memories' }, progress: null },
    { id: 'd6', tool: 'gemini', title: '이미지 캡션 만들기', project: 'photo-album', cwd: 'C:\\work\\photo-album', state: 'working', since: now - 5 * m, prompt: '사진 폴더의 사진마다 한 줄 설명 붙여줘', note: '48장 중 20장까지 설명을 붙였어요.', steps: [{ kind: '읽기', text: 'Reading photos/' }], current: { kind: '수정', text: 'Editing captions.json' }, progress: { done: 20, total: 48, current: '사진 설명 쓰기' } },
    { id: 'd7', tool: 'cursor', title: '버튼 디자인 바꾸기', project: 'shop-web', cwd: 'C:\\work\\shop-web', state: 'working', since: now - 1 * m, prompt: '결제 버튼을 둥글고 크게 바꿔줘', note: null, steps: [{ kind: '검색', text: 'Searching code: Button' }], current: { kind: '수정', text: 'Editing Button.tsx' }, progress: null },
    ...demoStory(now, m),
    // resting past the basket time: these wait in the basket
    { id: 'd10', tool: 'codex', title: '배포 스크립트 점검', project: 'infra', cwd: 'C:\\work\\infra', state: 'idle', since: now - 95 * m, prompt: '배포 스크립트에 빠진 단계 있는지 봐줘', note: '빠진 단계는 없었어요.', steps: [] },
    { id: 'd11', tool: 'gemini', title: '회의록 요약', project: 'notes', cwd: 'C:\\work\\notes', state: 'idle', since: now - 3 * 60 * m, prompt: '어제 회의록 세 줄로 요약해줘', note: '요약을 summary.md에 저장했어요.', steps: [] },
  ];
}

// a looping 90-second story so the demo shows the rules moving, not just standing still
function demoStory(now, m) {
  const t = Math.floor((now - DEMO_START) / 1000) % 90;
  // rabbit: works, stops and rests, rests until the basket time (sped up) and walks into the basket, then works again
  const rabbit = t < 20
    ? { state: 'working', since: now - 4 * m, current: { kind: '명령', text: 'Running npm test' }, note: '테스트를 돌리는 중이에요.' }
    : t < 60
      ? { state: 'idle', since: now - (REST_AFTER_MS - 20 * 1000) - (t - 20) * 1000 * 0.75, note: '테스트 9개 모두 통과했어요.' }
      : { state: 'working', since: now - (t - 60) * 1000, current: { kind: '생각', text: 'Planning the next step' }, note: '다시 일을 시작했어요.' };
  // the cat swaps between working and resting every 15 seconds
  const blink = Math.floor(t / 15) % 2 === 0;
  return [
    { id: 'd8', tool: 'openbot', title: 'QA Tester', project: 'session-pet', cwd: 'C:\\work\\session-pet', prompt: '체크리스트대로 테스트 돌려줘', steps: [{ kind: '명령', text: 'Running npm test' }], progress: null, ...rabbit },
    { id: 'd9', tool: 'claude-code', title: '오타 고치기', project: 'blog', cwd: 'C:\\work\\blog', prompt: '글 오타 찾아서 고쳐줘', steps: [{ kind: '읽기', text: 'Reading post.md' }], progress: null,
      ...(blink ? { state: 'working', since: now - 2 * m, current: { kind: '수정', text: 'Editing post.md' }, note: null } : { state: 'idle', since: now - (t % 15) * 1000, note: '오타 3개를 고쳤어요.' }) },
  ];
}

function tick() {
  if (hooksSupported && !DEMO && !SHOT && Date.now() - lastHookCleanup >= 60_000) {
    lastHookCleanup = Date.now();
    try { cleanHookLogs({ root: hookDirectory(), now: lastHookCleanup }); } catch { /* Retry on the next maintenance pass. */ }
  }
  refreshPets(DEMO ? demoSessions : readDesktopSessions);
}

// ids of the sessions that were known when the arrangement was picked up
let carriedIds;

function refreshPets(readSessions) {
  let list;
  const now = Date.now();
  const historyMs = settings.displayHours * 60 * 60 * 1000;
  try {
    list = readSessions({
      enabled, openBotFile: openBotFile(), hookDirectory: hooksSupported ? hookDirectory() : undefined,
      includeHookPrompts: hooksSupported && !DEMO && hookPromptsEnabled(hookDirectory()), now, historyMs,
    });
  } catch { list = []; }
  lastAll = list.filter((s) => enabled(s.tool) && isRecentSession(s, now, historyMs));
  list = lastAll
    .map((s) => ({ ...s, animal: animalOf(s.tool), toolName: toolName(s.tool) }));
  const byAge = (a, b) => (a.startedAt || a.since || now) - (b.startedAt || b.since || now);
  const changedMode = settings.arrangeMode !== appliedArrangeMode;
  const changedLayout = appliedArrangeMode
    && (settings.arrangeShape !== appliedArrangeShape || settings.arrangeCorner !== appliedArrangeCorner);
  const transition = (changedMode || changedLayout) && !drag;
  const arranged = transition ? settings.arrangeMode : appliedArrangeMode;
  // Sessions that appear while an arrangement is carried wait for the drop: the home display may still change, and they
  // must not take a place from a pet in the hand before then.
  if (arranged && drag?.group && carriedIds) list = list.filter((s) => carriedIds.has(s.id));
  const partition = partitionSessions(list, now, (id) =>
    (!transition && pets.get(id)?.open) || drag?.p.id === id, historyMs);
  // Layout choices made during a drag wait for the drop.
  const shape = drag ? appliedArrangeShape : settings.arrangeShape;
  const corner = drag ? appliedArrangeCorner : settings.arrangeCorner;
  const { visible, resting, targets } = arranged
    ? arrangePets(partition.visible, partition.resting, referenceArea(), BASKET_ID, drag?.p.id, settings.petScale, shape, corner)
    : partition;
  if (targets) saveRow(targets);
  applyWindowSettings();
  // Reserve the skins of pets staying on screen before assigning any new ones.
  const worn = [];
  for (const s of visible) {
    const old = pets.get(s.id);
    if (old?.animal !== s.animal) continue;
    s.palette = old.palette;
    worn.push(s);
  }
  const newcomers = visible.filter((s) => !s.palette).sort(byAge);
  if (startupSkins.size) {
    // Providers can become ready on different polls. Restore each saved session once.
    for (const s of newcomers) {
      const saved = startupSkins.get(s.id);
      if (saved?.animal !== s.animal || !Skins.paletteNames(s.animal).includes(saved.palette)) continue;
      if (worn.some((pet) => pet.animal === s.animal && pet.palette === saved.palette)) continue;
      s.palette = saved.palette;
      worn.push(s);
    }
    // A first appearance in the basket also consumes the saved skin.
    for (const s of resting) startupSkins.delete(s.id);
  }
  for (const s of newcomers) {
    if (s.palette) continue;
    s.palette = pickSkin(Skins.paletteNames(s.animal), s.animal, worn);
    worn.push(s);
  }
  if (resting.length || drag?.p.id === BASKET_ID) {
    visible.push({
      id: BASKET_ID,
      title: '쉬는 세션',
      // Keep the last look for the basket preview without reserving its skin.
      resting: resting.map((s) => {
        const previous = pets.get(s.id) ?? positions[s.id];
        return { ...s, palette: previous?.animal === s.animal ? previous.palette : undefined };
      }),
    });
  }
  const alive = new Set(visible.map((s) => s.id));
  if (arranged && drag) alive.add(drag.p.id);
  for (const [id, pet] of pets) {
    if (alive.has(id)) continue;
    if (drag?.p === pet) {
      if (!arranged && !DEMO && !SHOT) savePetPlacement(pet);
      drag = null;
    }
    motions.delete(pet);
    pets.delete(id);
    pet.win.destroy();
  }
  // Restore saved placements before new pets take their spots.
  if (!arranged) visible.sort((a, b) => Number(b.id === BASKET_ID) - Number(a.id === BASKET_ID)
    || Number(Boolean(positions[b.id])) - Number(Boolean(positions[a.id])) || byAge(a, b));
  const taken = [];
  const firstBasket = !arranged && !pets.has(BASKET_ID) && !savedSpot(BASKET_ID);
  for (const s of visible) {
    // the user picked another animal for this LLM: swap the pet in place, same spot
    const old = pets.get(s.id);
    const arrangedTarget = targets?.[s.id];
    const needsWindow = !old || (s.id !== BASKET_ID && old.animal !== s.animal);
    // A pet that needs a window waits for its arranged spot, including while a drag delays the switch.
    if (needsWindow && (settings.arrangeMode || arranged) && !arrangedTarget) continue;
    if (old && s.id !== BASKET_ID && old.animal !== s.animal) {
      if (drag?.p === old) drag = null;
      motions.delete(old);
      pets.delete(s.id);
      old.win.destroy();
    }
    const existing = pets.get(s.id);
    // A newly created basket reserves its exact corner before pets are placed.
    const basket = pets.get(BASKET_ID);
    const yieldCorner = !arranged && existing && basket && existing !== basket
      && firstBasket && overlaps(existing.pos, basket.pos);
    // while a group is carried, the arrangement stays where the hand holds it; it stands again on the drop
    const target = (drag?.group && existing ? null : arrangedTarget) ?? ((transition || !existing || yieldCorner)
      ? freePlacement(s.id, transition ? taken : [...pets.values()].filter((pet) => pet !== existing).map((pet) => pet.pos), visible)
      : null);
    const pet = existing || createPet(s, target);
    // Keep the saved skin available through every refresh before the first window.
    startupSkins.delete(s.id);
    if (existing) placePet(pet, target, transition);
    if (existing && target && !arranged && (!savedSpot(pet.id) || yieldCorner) && !DEMO && !SHOT) {
      savePetPlacement(pet, target);
    }
    taken.push(target ?? pet.pos);
    pet.session = s;
    send(pet);
  }
  appliedArrangeMode = arranged;
  appliedArrangeShape = shape;
  appliedArrangeCorner = corner;
  const count = (state) => list.filter((s) => s.state === state).length;
  if (tray) tray.setToolTip(`Session Pet · ${count('working')}마리 작업 중 / ${count('waiting') ? `${count('waiting')}마리 기다리는 중 / ` : ''}${count('idle')}마리 쉬는 중`);
  if (homeWin && !homeWin.isDestroyed()) homeWin.webContents.send('home:update', homeState());
}

function resetPositions() {
  const previous = positions;
  positions = {};
  const taken = [];
  const sessions = lastAll.length ? lastAll : [...pets.values()].map((pet) => pet.session);
  const ids = new Set([BASKET_ID, ...Object.keys(previous), ...sessions.map((s) => s.id)]);
  for (const id of ids) {
    const pet = pets.get(id);
    const spot = freePlacement(id, taken);
    taken.push(spot);
    positions[id] = {
      x: spot.x, y: spot.y,
      animal: pet?.animal ?? previous[id]?.animal,
      palette: pet?.palette ?? previous[id]?.palette,
    };
    if (pet && !appliedArrangeMode) placePet(pet, spot);
  }
  if (!DEMO && !SHOT && !save(posFile(), positions)) positions = previous;
}

function homeState(error = null) {
  const limits = DEMO ? {} : readPlanLimits(Date.now(), {
    includeCodex: enabled('codex'), includeOpenBot: enabled('openbot'),
  });
  const active = activeIds();
  return {
    error,
    settings: displaySettings(settings),
    appliedArrangeMode,
    version: app.getVersion(),
    packaged: app.isPackaged,
    openAtLogin: app.isPackaged && app.getLoginItemSettings().openAtLogin,
    hooksSupported,
    hookPrompts: hooksSupported && !DEMO && !SHOT && hookPromptsEnabled(hookDirectory()),
    hookControlsDisabled: Boolean(DEMO || SHOT),
    hookSetupError,
    providers: PROVIDERS.map((p) => {
      const dir = p.dir(), mine = lastAll.filter((s) => s.tool === p.id), animal = animalOf(p.id);
      return {
        id: p.id, name: p.name, animal, animalName: Skins.ANIMALS[animal].name, defaultAnimal: Skins.animalOf(p.id), url: p.url, dir,
        found: fs.existsSync(p.probe(dir)), enabled: enabled(p.id), active: active.includes(p.id), palettes: Skins.paletteNames(animal),
        // animal -> name of the other switched-on LLM wearing it: the home screen greys those out
        takenBy: Object.fromEntries([...takenAnimals(active, settings.animals, p.id)]
          .map(([a, id]) => [a, Skins.tool(id).name])),
        usesHook: Object.hasOwn(HOOK_PROVIDERS, p.id),
        sessions: mine.length, working: mine.filter((s) => s.state === 'working').length,
        waiting: mine.filter((s) => s.state === 'waiting').length,
        // account plan limits ({ plan, windows: [{ id: '5h' | 'week', usedPercent, resetsAt }] }) or null
        limits: limits[p.id] || null,
      };
    }),
  };
}

// home screen: register which LLMs get pets
function openHome() {
  if (homeWin && !homeWin.isDestroyed()) { homeWin.show(); homeWin.focus(); return; }
  homeWin = new BrowserWindow({
    width: 480, height: 720, minWidth: 420, minHeight: 480, title: 'Session Pet', backgroundColor: '#fbf4ea',
    autoHideMenuBar: true, show: false, icon: path.join(__dirname, '..', '..', 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'home.js'), contextIsolation: true, nodeIntegration: false },
  });
  homeWin.setMenu(null);
  homeWin.loadFile(path.join(__dirname, '..', 'renderer', 'home', 'home.html'));
  homeWin.once('ready-to-show', () => homeWin.show());
  homeWin.on('closed', () => { homeWin = null; });
  // A bubble kept open for Home still closes on a click elsewhere: Home losing focus to something outside the app closes it.
  homeWin.on('blur', () => setTimeout(() => {
    if (homeFocused()) return;
    // The pet that took the focus keeps its bubble; every other bubble left open for Home closes.
    for (const pet of [...pets.values()]) if (alive(pet) && !pet.win.isFocused()) closeBubbleOnBlur(pet);
  }, 0));
}

function menuTemplate() {
  return [
    { label: '홈 열기', click: openHome },
    { label: '바구니 열기', enabled: pets.has(BASKET_ID), click: () => {
      const basket = pets.get(BASKET_ID);
      if (!basket) return;
      const motion = motions.get(basket);
      if (motion) basket.pos = motion.to;
      motions.delete(basket);
      basket.open = true;
      layout(basket);
      basket.win.setIgnoreMouseEvents(true, { forward: true });
      basket.win.focus();
    } },
    { label: '동물 자리 초기화', click: resetPositions },
    { type: 'separator' },
    { label: '끄기', click: () => app.quit() },
  ];
}

const petOf = (e) => [...pets.values()].find((p) => !p.win.isDestroyed() && p.win.webContents.id === e.sender.id);

// installed build: group taskbar buttons and notifications under our own id, not "Electron"
if (process.platform === 'win32' && app.isPackaged) app.setAppUserModelId('io.github.sessionpet');

function restoreSettings() {
  const saved = load(cfgFile(), {});
  settings = Object.assign(settings, saved, displaySettings(saved));
  appliedSettings = displaySettings(settings);
  settings.providers = settings.providers || {};
  settings.animals = settings.animals && typeof settings.animals === 'object' ? settings.animals : {};
  if (hooksSupported && !DEMO && !SHOT && Object.keys(HOOK_PROVIDERS).some(enabled)) {
    try { updateHookScript(hookDirectory()); } catch {
      hookSetupError = '기존 훅을 업데이트하지 못했어요. 짧은 요청 내용이 계속 저장될 수 있으니 연결을 끄고 앱의 쓰기 권한을 확인해 주세요.';
    }
  }
  // older settings could give two LLMs the same animal: keep the latest pick, move the other one
  const settled = settleAnimals(activeIds(), settings.animals);
  if (JSON.stringify(settled) !== JSON.stringify(settings.animals)) { settings.animals = settled; save(cfgFile(), settings); }
  if ('showOpenBotSessions' in settings) {
    if (!('openbot' in settings.providers)) settings.providers.openbot = saved.showOpenBotSessions !== false;
    delete settings.showOpenBotSessions;
    save(cfgFile(), settings);
  }
  positions = load(posFile(), {});
  startupSkins = new Map(Object.entries(positions));
  arrangedPositions = load(rowFile(), {});
  if (!DEMO && !SHOT && Object.keys(DISPLAY_DEFAULTS).some((key) => saved[key] !== settings[key])) save(cfgFile(), settings);
  const homeRequested = process.argv.includes('--home');
  return DEMO ? homeRequested : !SHOT && (!saved.homeSeen || homeRequested || Boolean(hookSetupError));
}

function prepareTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'assets', 'tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate(menuTemplate())));
  tray.on('click', openHome);
}

function connectMessages() {
  const update = createHomeSettings({
    settings, providerIds, activeIds, hookProviders: HOOK_PROVIDERS, hooksSupported, demo: DEMO,
    configureHook: (id, value) => configureHook(id, value, { root: hookDirectory() }),
    setHookPrompts: (value) => {
      if (SHOT) throw new Error('Hook settings are disabled in screenshot mode');
      if (hookSetupError) { updateHookScript(hookDirectory()); hookSetupError = null; }
      setHookPrompts(value, hookDirectory());
    },
    clearHookLogs: () => {
      if (SHOT) throw new Error('Hook settings are disabled in screenshot mode');
      cleanHookLogs({ root: hookDirectory(), clear: true });
    },
    saveSettings: (next) => save(cfgFile(), next),
    refresh: tick,
    setOpenAtLogin: (openAtLogin) => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin }); },
  });
  registerHomeMessages(ipcMain, {
    homeState, update, providers: PROVIDERS, resetPositions,
    openPath: (folder) => shell.openPath(folder),
    openExternal: (url) => shell.openExternal(url),
    quit: () => app.quit(),
  });
  registerPetMessages(ipcMain, {
    petOf, layout,
    getDrag: () => drag,
    setDrag: (value) => {
      drag = value;
      if (value) motions.delete(value.p);
    },
    cursorPosition: () => screen.getCursorScreenPoint(),
    savePlacement: (pet) => {
      if (appliedArrangeMode) return;
      if (pet.id === BASKET_ID && !settings.arrangeMode) {
        const { width, height } = cat();
        const displayAt = (x, y) => screen.getDisplayNearestPoint({ x: Math.round(x + width / 2), y: Math.round(y + height / 2) });
        const target = displayAt(pet.pos.x, pet.pos.y);
        if (target.id !== displayAt(drag.cx, drag.cy).id) {
          settings.referenceDisplay = referenceOf(target);
          if (!DEMO && !SHOT) save(cfgFile(), settings);
        }
      }
      if (!DEMO && !SHOT) savePetPlacement(pet);
    },
    // Shift-drag: the pets on the dragged pet's display move as one. In arrange mode the whole arrangement moves and,
    // on the drop, stands again on the home display (the display it was dropped on, if that is another one).
    // A mode change that waits for the drop is not a group to move.
    startGroup: (held) => {
      if (settings.arrangeMode !== appliedArrangeMode) return null;
      carriedIds = new Set(lastAll.map((s) => s.id));
      const { width, height } = cat();
      const items = [...pets.values()].filter((pet) => pet.ready).map((pet) => {
        const pos = motions.get(pet)?.to ?? pet.pos;
        const display = screen.getDisplayNearestPoint({ x: Math.round(pos.x + width / 2), y: Math.round(pos.y + height / 2) });
        return { id: pet.id, pos: { ...pos }, displayId: display.id, area: display.workArea };
      });
      const members = pickMembers(held.id, items);
      // one arranged pet still carries the arrangement: its drop picks the home display like a bigger group's
      if (members.length < 2 && !appliedArrangeMode) return null;
      const group = members.map(({ id }) => pets.get(id));
      const startDisplayId = items.find((item) => item.id === held.id).displayId;
      // The display the group may stand on right now: the one under the dragged pet, if the whole group fits there.
      let stand = items.find((item) => item.id === held.id).area;
      // Only the chosen windows stop their animation; their window follows the final spot right away.
      for (const pet of group) {
        const motion = motions.get(pet);
        if (!motion) continue;
        motions.delete(pet);
        pet.pos = motion.to;
        layout(pet);
      }
      // A pet that leaves during the drag (rests in the basket, session ends) or is replaced by a new window drops out of the group.
      const alive = () => group.filter((pet) => pets.get(pet.id) === pet && !pet.win.isDestroyed());
      let closed = false;
      return {
        get pets() { return alive(); },
        startDisplayId,
        move: (dx, dy) => {
          const live = alive();
          if (!closed) {
            closed = true;
            // Other pets' open bubbles would drag a big window around.
            for (const pet of live) if (pet !== held && pet.open) { pet.open = false; pet.win.setIgnoreMouseEvents(false); }
          }
          const byId = new Map(live.map((pet) => [pet.id, pet]));
          // The display under the dragged pet decides where the group may stand, so a drag can carry everyone to the next display
          // and the whole group stops at that display's edge. Edge limits use only the members still alive.
          const start = members[0];
          const { width, height } = cat();
          const liveMembers = members.filter(({ id }) => byId.has(id));
          const under = screen.getDisplayNearestPoint({ x: Math.round(start.x + dx + width / 2), y: Math.round(start.y + dy + height / 2) }).workArea;
          // A display the group does not fit on cannot take it: the group keeps to the last display that could.
          if (fitsArea(liveMembers, under, settings.petScale)) stand = under;
          return moveGroup(liveMembers, dx, dy, stand, settings.petScale)
            .map((next) => ({ ...next, pet: byId.get(next.id) }));
        },
      };
    },
    savePlacements: (list, startDisplayId) => {
      // Dropped on another display: the pets now live there (like F8), so rows, new pets and the basket do not go back.
      const { width, height } = cat();
      const target = list[0] && screen.getDisplayNearestPoint({ x: Math.round(list[0].pos.x + width / 2), y: Math.round(list[0].pos.y + height / 2) });
      if (target && target.id !== startDisplayId) {
        settings.referenceDisplay = referenceOf(target);
        if (!DEMO && !SHOT) save(cfgFile(), settings);
      }
      // arranged pets never save their own spots; the finished drag lays them out again
      if (DEMO || SHOT || appliedArrangeMode) return;
      for (const pet of list) savePetPlacement(pet, pet.pos, false);
      save(posFile(), positions);
    },
    finishDrag: () => { if (appliedArrangeMode || settings.arrangeMode) tick(); },
    stopMoving: (pet) => {
      const motion = motions.get(pet);
      if (motion) pet.pos = motion.to;
      motions.delete(pet);
    },
    showMenu: (pet) => {
      if (pet) menuPets.add(pet);
      Menu.buildFromTemplate(menuTemplate()).popup({ ...(pet ? { window: pet.win } : {}), callback: () => { if (pet) menuPets.delete(pet); } });
    },
  });
  const reflow = () => {
    displayTimer ??= setTimeout(() => {
      displayTimer = undefined;
      for (const [pet, { to }] of motions) pet.pos = to;
      motions.clear();
      // Shutdown of an external display can interrupt its mouse capture.
      drag = null;
      if (appliedArrangeMode) tick();
      else {
        for (const pet of pets.values()) {
          // A display that came back brings the pet home: the saved spot wins while it lies on a connected display.
          // While its display is missing the pet only stands on a temporary spot; nothing is saved here.
          const spot = savedSpot(pet.id);
          if (spot && sameSpot(clampCat(spot), spot)) pet.pos = { x: spot.x, y: spot.y };
          layout(pet);
        }
      }
    }, 75);
  };
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, reflow);
}

// A second launch asks the existing app to open Home.
if (SHOT || app.requestSingleInstanceLock()) {
  startApp({
    app, restore: restoreSettings, connect: connectMessages, prepareTray, refresh: tick,
    openHome: (initialHome) => {
      openHome();
      if (initialHome && !DEMO && !SHOT) {
        settings.homeSeen = true;
        save(cfgFile(), settings);
      }
    },
    startPolling: () => setInterval(tick, 1000),
  }).then(() => { if (SHOT) shotMode(); });
} else {
  app.quit();
}

// screenshot check: open the first cat's bubble, then save every window and its screen position
async function shotMode() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(2500);
  if (process.env.SHOT_HOME) {
    openHome(); await wait(2000);
    fs.writeFileSync(`${SHOT}-home.png`, (await homeWin.webContents.capturePage()).toPNG());
    app.quit(); return;
  }
  const first = [...pets.values()].find((p) => p.animal === (process.env.SHOT_OPEN || 'cat')) || [...pets.values()][0];
  if (first) { first.win.webContents.executeJavaScript("window.dispatchEvent(new Event('pet-open'))"); await wait(800); }
  const out = [];
  let i = 0;
  for (const p of pets.values()) {
    const file = `${SHOT}-win${i++}.png`;
    fs.writeFileSync(file, (await p.win.webContents.capturePage()).toPNG());
    out.push({ file, bounds: p.win.getBounds(), palette: p.palette, title: p.session.title, state: p.session.state });
  }
  fs.writeFileSync(SHOT + '-manifest.json', JSON.stringify({ scale: screen.getPrimaryDisplay().scaleFactor, windows: out }, null, 1));
  app.quit();
}

// the Windows light/dark theme changed: pets on auto text colour follow it at once
if (nativeTheme && nativeTheme.on) nativeTheme.on('updated', () => { for (const pet of pets.values()) if (pet.ready) sendAppearance(pet); });

app.on('window-all-closed', (e) => e.preventDefault()); // stay running with no sessions (tray icon remains)
