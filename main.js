// Desktop session pets: one pixel pet per session (by default Claude Code = cat, Codex = hamster,
// OpenBot teammate = rabbit; the user can pick another animal per LLM on the home screen;
// the table lives in src/core/skins.js), each in its own
// transparent, always-on-top window. A cat appears when a session opens and leaves
// when it closes. Each cat gets its own color and its own speech bubble.
const { app, BrowserWindow, ipcMain, screen, Menu, Tray, nativeImage, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readDesktopSessions } = require('./reader-desktop');
const { HOOK_PROVIDERS, configPath, hookEnabled, configureHook } = require('./provider-hooks');
const { isRecentSession, partitionSessions } = require('./session-policy');

const DEMO = process.argv.includes('--demo');
const SHOT = (process.argv.find((x) => x.startsWith('--shot=')) || '').slice(7);
// the demo keeps its own settings and spots, so it never changes the real app's settings
if (DEMO) app.setPath('userData', path.join(app.getPath('temp'), 'SessionPet-demo'));
const DEMO_START = Date.now();
const OPEN_W = 340, OPEN_H = 460;   // window size while the bubble is open
const CAT_W = 56, CAT_H = 68;       // window size while closed (just the cat)
const GAP = 64;                     // spacing between new cats
// Tools differ only by skin; the one table lives in src/core/skins.js.
const Skins = require('./src/core/skins');
const toolName = (tool) => Skins.tool(tool).name;
const BASKET_ID = 'resting-basket';
const posFile = () => path.join(app.getPath('userData'), 'positions.json');
const cfgFile = () => path.join(app.getPath('userData'), 'settings.json');

// LLMs a user can register on the home screen: only where their records live; name and skin come from skins.js
const PROVIDERS = [
  { id: 'claude-code', dir: () => path.join(os.homedir(), '.claude'), probe: (d) => path.join(d, 'projects'), url: 'https://code.claude.com/docs' },
  { id: 'codex', dir: () => path.join(os.homedir(), '.codex'), probe: (d) => path.join(d, 'sessions'), url: 'https://github.com/openai/codex' },
  { id: 'openbot', dir: () => path.join(process.env.APPDATA || os.homedir(), 'OpenBot'), probe: (d) => path.join(d, 'openbot.db'), url: null },
  ...Object.entries(HOOK_PROVIDERS).map(([id, { url }]) => ({
    id, url, dir: () => path.dirname(configPath(id)), probe: () => configPath(id),
  })),
].map((p) => ({ ...p, name: Skins.tool(p.id).name }));

const palettesBySession = new Map();
const pets = new Map(); // sessionId -> { win, pos, palette, open, session }
// settings.animals: the animal the user picked per LLM on the home screen ({ [toolId]: animal })
let settings = { providers: {}, animals: {} }, positions = {}, tray = null, drag = null;
let homeWin = null, lastAll = [];
const enabled = (id) => Object.hasOwn(HOOK_PROVIDERS, id) ? hookEnabled(id) : settings.providers[id] !== false;
const animalOf = (tool) => Skins.animalFor(tool, settings.animals);

function load(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
function save(file, data) { try { fs.writeFileSync(file, JSON.stringify(data)); } catch {} }
const home = () => { const a = screen.getPrimaryDisplay().workArea; return { x: a.x + a.width - CAT_W - 40, y: a.y + a.height - CAT_H - 8 }; };

function clampCat(p, point = { x: Math.round(p.x + CAT_W / 2), y: Math.round(p.y + CAT_H / 2) }) {
  const a = screen.getDisplayNearestPoint(point).workArea;
  return { x: Math.min(Math.max(p.x, a.x), a.x + a.width - CAT_W), y: Math.min(Math.max(p.y, a.y), a.y + a.height - CAT_H), a };
}

// keep the cat where the user put it; when open, grow the window around it so the bubble fits on screen
function layout(pet, point) {
  const c = clampCat(pet.pos, point); pet.pos = { x: c.x, y: c.y };
  let b, l;
  if (!pet.open) {
    b = { x: c.x, y: c.y, width: CAT_W, height: CAT_H };
    l = { catLeft: 0, catTop: 0, dir: 'up', W: CAT_W, H: CAT_H };
  } else {
    const a = c.a;
    const wx = Math.min(Math.max(Math.round(c.x + CAT_W / 2 - OPEN_W / 2), a.x), a.x + a.width - OPEN_W);
    const up = c.y - (OPEN_H - CAT_H) >= a.y;
    const wy = up ? c.y - (OPEN_H - CAT_H) : c.y;
    b = { x: wx, y: wy, width: OPEN_W, height: OPEN_H };
    l = { catLeft: c.x - wx, catTop: up ? OPEN_H - CAT_H : 0, dir: up ? 'up' : 'down', W: OPEN_W, H: OPEN_H };
  }
  pet.win.setBounds(b);
  pet.win.webContents.send('layout', { ...l, CAT_W, CAT_H, open: pet.open });
}

function freeSpot() {
  const h = home(), taken = [...pets.values()].map((p) => p.pos);
  for (let i = 0; i < 30; i++) {
    const p = { x: h.x - i * GAP, y: h.y };
    if (!taken.some((t) => Math.abs(t.x - p.x) < GAP - 8 && Math.abs(t.y - p.y) < CAT_H)) return p;
  }
  return h;
}

function savePetPlacement(pet) {
  delete positions[pet.id];
  positions[pet.id] = { ...pet.pos, animal: pet.animal, palette: pet.palette };
  const basket = positions[BASKET_ID];
  positions = Object.fromEntries(Object.entries(positions).filter(([id]) => id !== BASKET_ID).slice(-40));
  if (basket) positions[BASKET_ID] = basket;
  save(posFile(), positions);
}

function sessionPalette(id, animal) {
  const list = Skins.paletteNames(animal);
  // keep a session's skin only while it wears the same animal: "gray" names a cat, a hamster and a monkey skin
  const mine = (skin) => skin?.animal === animal && skin.palette;
  const saved = mine(palettesBySession.get(id)) || mine(positions[id]);
  if (list.includes(saved)) {
    palettesBySession.set(id, { animal, palette: saved });
    return saved;
  }
  // the least-worn skin in table order: unused skins first, then the round starts again from skin 1
  const worn = new Map(list.map((color) => [color, 0]));
  for (const skin of palettesBySession.values()) {
    if (skin.animal === animal && worn.has(skin.palette)) worn.set(skin.palette, worn.get(skin.palette) + 1);
  }
  const palette = list.reduce((best, color) => (worn.get(color) < worn.get(best) ? color : best), list[0]);
  palettesBySession.set(id, { animal, palette });
  return palette;
}

function createPet(s) {
  const animal = s.id === BASKET_ID ? 'basket' : s.animal || animalOf(s.tool);
  const saved = positions[s.id];
  const palette = s.palette || 'default';
  const win = new BrowserWindow({
    width: CAT_W, height: CAT_H, transparent: true, frame: false, resizable: false, hasShadow: false, show: false,
    alwaysOnTop: true, skipTaskbar: true, maximizable: false, fullscreenable: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'src', 'preload', 'pet.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true);
  // A saved spot that another pet already sits on (e.g. a session that went to rest) gets a free spot instead.
  const onTop = (p) => [...pets.values()].some((t) => Math.abs(t.pos.x - p.x) < CAT_W / 2 && Math.abs(t.pos.y - p.y) < CAT_H / 2);
  const spot = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) && !onTop(saved) ? saved : freeSpot();
  const { x, y } = clampCat(spot);
  const pet = { id: s.id, win, animal, palette, open: false, session: s, pos: { x, y } };
  pets.set(s.id, pet);
  if (!DEMO && !SHOT) savePetPlacement(pet);
  win.loadFile(path.join(__dirname, 'src', 'renderer', 'pet', 'index.html'), { query: { animal, palette } });
  win.webContents.on('did-finish-load', () => { layout(pet); send(pet); win.showInactive(); });
  return pet;
}

function send(pet) {
  if (pet.win.isDestroyed()) return;
  pet.win.webContents.send('session', { ...pet.session, animal: pet.animal, toolName: toolName(pet.session.tool) });
}

function demoSessions() {
  const now = Date.now(), m = 60000;
  return [
    { id: 'd1', tool: 'claude-code', title: '로그인 버그 고치기', project: 'shop-web', cwd: 'C:\\work\\shop-web', state: 'working', branch: 'fix/login-refresh', model: 'claude-opus-5-5', since: now - 12 * m, activity: 'auth.ts 수정 중', prompt: '로그인한 뒤 새로고침하면 로그인이 풀리는 버그 고쳐줘. 테스트도 같이 돌려줘', progress: { done: 3, total: 5, current: '테스트 실행 중' }, note: '새로고침할 때 토큰을 저장소에서 다시 읽지 않는 게 원인이었어요. auth.ts를 고친 뒤 테스트를 돌려 볼게요.', steps: [{ kind: '메모리', text: 'CLAUDE.md 읽기' }, { kind: '수정', text: 'auth.ts 수정' }, { kind: '명령', text: 'npm test 실행' }], current: { kind: '생각', text: '결과 보고 생각하는 중' } },
    { id: 'd2', tool: 'claude-code', title: 'README 정리', project: 'voice-mail-miniagent', cwd: 'C:\\work\\voice-mail-miniagent', state: 'waiting', waitingFor: 'input needed', branch: 'docs/readme-windows', model: 'claude-sonnet-5-5', since: now - 3 * m, activity: 'README.md 수정 중', prompt: 'README 설치 방법을 윈도우 기준으로 다시 써줘. PowerShell 명령으로 바꾸고, 파이썬 버전 확인하는 단계도 넣어줘', progress: null, note: null, steps: [{ kind: '웹', text: 'docs.python.org 접속' }, { kind: 'MCP', text: 'github · get file contents' }], current: { kind: 'MCP', text: 'github · get file contents' } },
    { id: 'd3', tool: 'claude-code', title: '데이터 분석 노트북', project: 'rag-study', cwd: 'C:\\work\\rag-study', state: 'idle', since: now - 41 * m, activity: null, prompt: '결과 그래프 그려줘', progress: { done: 4, total: 4, current: null }, note: '월별 정확도 그래프를 results.png로 저장했어요.', steps: [] },
    { id: 'd4', tool: 'codex', title: 'API 응답 속도 개선', project: 'shop-api', cwd: 'C:\\work\\shop-api', state: 'working', branch: 'perf/orders-query', model: 'gpt-6.2-sol', since: now - 7 * m, prompt: '주문 목록 API가 느린데 원인 찾아서 고쳐줘', note: 'N+1 쿼리가 원인이라 주문 조회를 한 번에 묶는 중이에요.', steps: [{ kind: '서버', text: 'psql 로 실행 계획 확인' }, { kind: '수정', text: 'orders.py 수정' }], current: { kind: '수정', text: 'orders.py 수정' }, progress: { done: 1, total: 3, current: '쿼리 묶기' } },
    { id: 'd5', tool: 'openbot', title: 'BackEnd', project: 'backend-agent', cwd: 'C:\\work\\backend-agent', state: 'working', since: now - 2 * m, prompt: '세션 상태를 읽는 코드 검토해줘', note: null, steps: [{ kind: 'MCP', text: 'openbot · channel history' }, { kind: '메모리', text: 'openbot · search memories' }], current: { kind: '메모리', text: 'openbot · search memories' }, progress: null },
    { id: 'd6', tool: 'gemini', title: '이미지 캡션 만들기', project: 'photo-album', cwd: 'C:\\work\\photo-album', state: 'working', since: now - 5 * m, prompt: '사진 폴더의 사진마다 한 줄 설명 붙여줘', note: '48장 중 20장까지 설명을 붙였어요.', steps: [{ kind: '읽기', text: 'photos/ 폴더 읽기' }], current: { kind: '수정', text: 'captions.json 쓰기' }, progress: { done: 20, total: 48, current: '사진 설명 쓰기' } },
    { id: 'd7', tool: 'cursor', title: '버튼 디자인 바꾸기', project: 'shop-web', cwd: 'C:\\work\\shop-web', state: 'working', since: now - 1 * m, prompt: '결제 버튼을 둥글고 크게 바꿔줘', note: null, steps: [{ kind: '검색', text: 'Button 컴포넌트 찾기' }], current: { kind: '수정', text: 'Button.tsx 수정' }, progress: null },
    ...demoStory(now, m),
    // resting 30+ minutes: these wait in the basket
    { id: 'd10', tool: 'codex', title: '배포 스크립트 점검', project: 'infra', cwd: 'C:\\work\\infra', state: 'idle', since: now - 95 * m, prompt: '배포 스크립트에 빠진 단계 있는지 봐줘', note: '빠진 단계는 없었어요.', steps: [] },
    { id: 'd11', tool: 'gemini', title: '회의록 요약', project: 'notes', cwd: 'C:\\work\\notes', state: 'idle', since: now - 3 * 60 * m, prompt: '어제 회의록 세 줄로 요약해줘', note: '요약을 summary.md에 저장했어요.', steps: [] },
  ];
}

// a looping 90-second story so the demo shows the rules moving, not just standing still
function demoStory(now, m) {
  const t = Math.floor((now - DEMO_START) / 1000) % 90;
  // rabbit: works, stops and rests, rests 30 minutes (sped up) and walks into the basket, then works again
  const rabbit = t < 20
    ? { state: 'working', since: now - 4 * m, current: { kind: '명령', text: 'npm test 실행' }, note: '테스트를 돌리는 중이에요.' }
    : t < 60
      ? { state: 'idle', since: now - (29 * 60 + 40) * 1000 - (t - 20) * 1000 * 0.75, note: '테스트 9개 모두 통과했어요.' }
      : { state: 'working', since: now - (t - 60) * 1000, current: { kind: '생각', text: '다음 작업 정리 중' }, note: '다시 일을 시작했어요.' };
  // the cat swaps between working and resting every 15 seconds
  const blink = Math.floor(t / 15) % 2 === 0;
  return [
    { id: 'd8', tool: 'openbot', title: 'QA Tester', project: 'session-pet', cwd: 'C:\\work\\session-pet', prompt: '체크리스트대로 테스트 돌려줘', steps: [{ kind: '명령', text: 'npm test 실행' }], progress: null, ...rabbit },
    { id: 'd9', tool: 'claude-code', title: '오타 고치기', project: 'blog', cwd: 'C:\\work\\blog', prompt: '글 오타 찾아서 고쳐줘', steps: [{ kind: '읽기', text: 'post.md 읽기' }], progress: null,
      ...(blink ? { state: 'working', since: now - 2 * m, current: { kind: '수정', text: 'post.md 수정' }, note: null } : { state: 'idle', since: now - (t % 15) * 1000, note: '오타 3개를 고쳤어요.' }) },
  ];
}

function tick() {
  let list;
  const now = Date.now();
  try { list = DEMO ? demoSessions() : readDesktopSessions(); } catch { list = []; }
  lastAll = list.filter((s) => isRecentSession(s, now));
  const currentIds = new Set(lastAll.map((s) => s.id));
  for (const id of palettesBySession.keys()) {
    if (!currentIds.has(id)) palettesBySession.delete(id);
  }
  list = lastAll.filter((s) => enabled(s.tool));
  for (const s of list) {
    if (positions[s.id]?.palette) sessionPalette(s.id, animalOf(s.tool));
  }
  list = list.map((s) => {
    const animal = animalOf(s.tool);
    return { ...s, animal, palette: sessionPalette(s.id, animal), toolName: toolName(s.tool) };
  });
  const { visible, resting } = partitionSessions(list, now, (id) => pets.get(id)?.open || drag?.p.id === id);
  if (resting.length) {
    visible.push({
      id: BASKET_ID,
      title: '쉬는 세션',
      // each resting session keeps the skin it wore on the desktop
      resting,
    });
  }
  const alive = new Set(visible.map((s) => s.id));
  for (const [id, pet] of pets) {
    if (alive.has(id)) continue;
    if (drag?.p === pet) { savePetPlacement(pet); drag = null; }
    pet.win.destroy();
    pets.delete(id);
  }
  // Restore saved placements before new pets take their colors or spots.
  if (!DEMO) visible.sort((a, b) => Number(Boolean(positions[b.id])) - Number(Boolean(positions[a.id]))
    || (a.startedAt || a.since || now) - (b.startedAt || b.since || now));
  for (const s of visible) {
    // the user picked another animal for this LLM: swap the pet in place, same spot
    const old = pets.get(s.id);
    if (old && s.id !== BASKET_ID && old.animal !== s.animal) {
      if (drag?.p === old) drag = null;
      old.win.destroy();
      pets.delete(s.id);
    }
    const pet = pets.get(s.id) || createPet(s);
    pet.session = s;
    send(pet);
  }
  const count = (state) => list.filter((s) => s.state === state).length;
  if (tray) tray.setToolTip(`Session Pet · ${count('working')}마리 작업 중 / ${count('waiting') ? `${count('waiting')}마리 기다리는 중 / ` : ''}${count('idle')}마리 쉬는 중`);
  if (homeWin && !homeWin.isDestroyed()) homeWin.webContents.send('home:update', homeState());
}

function resetPositions() {
  positions = {};
  const list = [...pets.values()]; list.forEach((p) => { p.pos = { x: -9999, y: -9999 }; });
  list.forEach((p) => {
    p.pos = freeSpot();
    layout(p);
    positions[p.id] = { ...p.pos, palette: p.palette };
  });
  save(posFile(), positions);
}

function homeState(error = null) {
  return {
    error,
    version: app.getVersion(),
    packaged: app.isPackaged,
    openAtLogin: app.isPackaged && app.getLoginItemSettings().openAtLogin,
    providers: PROVIDERS.map((p) => {
      const dir = p.dir(), mine = lastAll.filter((s) => s.tool === p.id), animal = animalOf(p.id);
      return {
        id: p.id, name: p.name, animal, animalName: Skins.ANIMALS[animal].name, defaultAnimal: Skins.animalOf(p.id), url: p.url, dir,
        found: fs.existsSync(p.probe(dir)), enabled: enabled(p.id), palettes: Skins.paletteNames(animal),
        usesHook: Object.hasOwn(HOOK_PROVIDERS, p.id),
        sessions: mine.length, working: mine.filter((s) => s.state === 'working').length,
        waiting: mine.filter((s) => s.state === 'waiting').length,
      };
    }),
  };
}

// home screen: register which LLMs get pets
function openHome() {
  if (homeWin && !homeWin.isDestroyed()) { homeWin.show(); homeWin.focus(); return; }
  homeWin = new BrowserWindow({
    width: 480, height: 720, minWidth: 420, minHeight: 480, title: 'Session Pet', backgroundColor: '#fbf4ea',
    autoHideMenuBar: true, show: false, icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'src', 'preload', 'home.js'), contextIsolation: true, nodeIntegration: false },
  });
  homeWin.setMenu(null);
  homeWin.loadFile(path.join(__dirname, 'src', 'renderer', 'home', 'home.html'));
  homeWin.once('ready-to-show', () => homeWin.show());
  homeWin.on('closed', () => { homeWin = null; });
}

function menuTemplate() {
  return [
    { label: '홈 열기', click: openHome },
    { label: '바구니 열기', enabled: pets.has(BASKET_ID), click: () => {
      const basket = pets.get(BASKET_ID);
      if (!basket) return;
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

// one app at a time; starting it again opens the home screen
const firstInstance = SHOT || app.requestSingleInstanceLock();
if (!firstInstance) app.quit();
app.on('second-instance', () => openHome());

app.whenReady().then(() => {
  if (!firstInstance) return;
  const saved = load(cfgFile(), {});
  settings = Object.assign(settings, saved);
  settings.providers = settings.providers || {};
  settings.animals = settings.animals && typeof settings.animals === 'object' ? settings.animals : {};
  if ('showOpenBotSessions' in settings) {
    if (!('openbot' in settings.providers)) settings.providers.openbot = saved.showOpenBotSessions !== false;
    delete settings.showOpenBotSessions;
    save(cfgFile(), settings);
  }
  positions = load(posFile(), {});
  const icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.on('right-click', () => tray.popUpContextMenu(Menu.buildFromTemplate(menuTemplate())));
  tray.on('click', openHome);

  ipcMain.handle('home:get', () => homeState());
  ipcMain.handle('home:set', (_e, key, value) => {
    if (key.startsWith('provider:')) {
      const id = key.slice(9);
      if (!PROVIDERS.some((p) => p.id === id)) return homeState();
      if (Object.hasOwn(HOOK_PROVIDERS, id)) {
        if (DEMO) return homeState('데모에서는 실제 도구 설정을 바꿀 수 없어요.');
        try { configureHook(id, !!value); } catch {
          return homeState('연결 설정을 저장하지 못했어요. 설정 파일 형식과 쓰기 권한을 확인해 주세요.');
        }
      } else {
        settings.providers[id] = !!value;
        save(cfgFile(), settings);
      }
      tick();
    }
    else if (key.startsWith('animal:')) {
      const id = key.slice(7);
      if (PROVIDERS.some((p) => p.id === id) && Object.prototype.hasOwnProperty.call(Skins.ANIMALS, value)) {
        if (value === Skins.animalOf(id)) delete settings.animals[id]; else settings.animals[id] = value;
        save(cfgFile(), settings); tick();
      }
    }
    else if (key === 'openAtLogin' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!value });
    return homeState();
  });
  ipcMain.handle('home:open-folder', (_e, p) => { if (PROVIDERS.some((x) => x.dir() === p)) shell.openPath(p); });
  ipcMain.handle('home:open-link', (_e, u) => { if (PROVIDERS.some((x) => x.url && x.url === u)) shell.openExternal(u); });
  ipcMain.handle('home:reset-positions', () => resetPositions());
  ipcMain.handle('home:quit', () => app.quit());

  tick();
  // first run, or started from the Start menu with --home: show the home screen
  if (!SHOT && !DEMO && (!saved.homeSeen || process.argv.includes('--home'))) { openHome(); settings.homeSeen = true; save(cfgFile(), settings); }
  if (process.argv.includes('--home') && DEMO) openHome();
  setInterval(tick, 1000);
  screen.on('display-metrics-changed', () => pets.forEach((pet) => layout(pet)));

  ipcMain.on('set-open', (e, v) => {
    const p = petOf(e);
    if (!p) return;
    p.open = !!v;
    if (!p.open) p.win.setIgnoreMouseEvents(false);
    layout(p);
    if (v) p.win.moveTop();
  });
  ipcMain.on('hit', (e, on) => { const p = petOf(e); if (p && p.open) p.win.setIgnoreMouseEvents(!(on || drag?.p === p), { forward: true }); });
  // Mouse drags follow the real cursor (DIP), so mixed-DPI monitors and dropped events cannot make the pet jump.
  ipcMain.on('drag-start', (e, s) => {
    const p = petOf(e);
    if (!p) return;
    // start and move must read the same coordinate source, or any window/clientX mismatch becomes a fixed offset
    const from = s.cursor ? screen.getCursorScreenPoint() : s;
    drag = { p, cursor: !!s.cursor, sx: from.x, sy: from.y, cx: p.pos.x, cy: p.pos.y };
  });
  ipcMain.on('drag-move', (e, point) => {
    if (!drag || petOf(e) !== drag.p) return;
    const to = drag.cursor ? screen.getCursorScreenPoint() : point;
    if (!to) return;
    drag.p.pos = { x: drag.cx + to.x - drag.sx, y: drag.cy + to.y - drag.sy };
    layout(drag.p, drag.cursor ? to : undefined);
  });
  ipcMain.on('drag-end', (e, moved) => {
    if (!drag || petOf(e) !== drag.p) return;
    if (moved && !DEMO && !SHOT) savePetPlacement(drag.p);
    drag = null;
  });
  ipcMain.on('menu', (e) => { const p = petOf(e); Menu.buildFromTemplate(menuTemplate()).popup(p ? { window: p.win } : {}); });

  if (SHOT) shotMode();
});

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

app.on('window-all-closed', (e) => e.preventDefault()); // stay running with no sessions (tray icon remains)
