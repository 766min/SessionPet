const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { runInNewContext } = require('node:vm');
const { configureHook, configPath, hookEnabled, updateHookScript, setHookPrompts } = require('../src/providers/hooks/setup');
const { readHookSessions, sessionFromLines, cleanHookLogs } = require('../src/providers/hooks/reader');
const { RECENT_HISTORY_MS } = require('../src/core/session-policy');

function loadHookSetup(platform, env = {}) {
  const filename = require.resolve('../src/providers/hooks/setup');
  const module = { exports: {} };
  runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module, require: createRequire(filename), __dirname: path.dirname(filename), process: { platform, env },
  }, { filename });
  return module.exports;
}

test('macOS and Linux refuse hook changes without creating or touching provider settings', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session pet unsupported hooks '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'app data', 'hooks');
  const cursor = configPath('cursor', home);
  const original = '{"version":1,"hooks":{}}';
  fs.mkdirSync(path.dirname(cursor), { recursive: true });
  fs.writeFileSync(cursor, original);

  for (const platform of ['darwin', 'linux']) {
    const { configureHook } = loadHookSetup(platform);
    for (const id of ['grok', 'gemini', 'cursor']) {
      for (const enabled of [true, false]) {
        assert.throws(() => configureHook(id, enabled, { home, root }), /Windows/);
      }
    }
  }
  assert.equal(fs.readFileSync(cursor, 'utf8'), original);
  for (const id of ['grok', 'gemini']) assert.equal(fs.existsSync(configPath(id, home)), false);
  assert.equal(fs.existsSync(root), false);
});

test('hook root uses Electron userData outside Windows and keeps the Windows legacy folder', () => {
  const local = path.join('profile', 'AppData', 'Local');
  const userData = path.join('home', 'Library', 'Application Support', 'Session Pet');
  assert.equal(loadHookSetup('darwin', { LOCALAPPDATA: local }).hookRoot(userData), path.join(userData, 'hooks'));
  assert.equal(loadHookSetup('win32', { LOCALAPPDATA: local }).hookRoot(userData), path.join(local, 'SessionPet', 'hooks'));
  assert.equal(loadHookSetup('win32').hookRoot(userData), path.join(os.homedir(), 'SessionPet', 'hooks'));
});

test('desktop hook setup preserves user settings and avoids duplicate entries', (t) => {
  const { configureHook } = loadHookSetup('win32');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session pet setup '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { home, root: path.join(home, 'app data') };
  const file = configPath('cursor', home);
  const existing = { version: 1, hooks: { stop: [{ command: 'user-script' }] } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(existing));
  configureHook('cursor', true, options);
  configureHook('cursor', true, options);
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(config.hooks.stop[0], existing.hooks.stop[0]);
  assert.equal(config.hooks.stop.length, 2);
  assert.equal(hookEnabled('cursor', options.root), true);
  configureHook('cursor', false, options);
  assert.equal(hookEnabled('cursor', options.root), false);
  fs.writeFileSync(file, 'invalid existing configuration');
  assert.throws(() => configureHook('cursor', true, options));
  assert.equal(fs.readFileSync(file, 'utf8'), 'invalid existing configuration');
});

test('an older turn cannot stop the current session', () => {
  const lines = [
    { phase: 'start', generation: '1', at: 1 },
    { phase: 'start', generation: '2', at: 2, version: 2, prompt: 'New request' },
    { phase: 'stop', generation: '1', at: 3 },
  ].map((event) => JSON.stringify({ session: 'same', ...event }));
  assert.equal(sessionFromLines(lines, 'cursor', 4).state, 'working');
  assert.equal(sessionFromLines(lines, 'cursor', 4, { includePrompts: true }).title, 'New request');
});

test('hook upgrade, expiration and explicit clearing leave original tool files alone', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session pet retention '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'SessionPet', 'hooks');
  const dir = path.join(root, 'cursor');
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
    return file;
  };
  const now = Date.now();
  const legacy = write(path.join(dir, 'a'.repeat(64) + '.jsonl'), JSON.stringify({
    session: 'legacy', at: now - 2000, phase: 'start', prompt: 'old private request', cwd: home,
  }) + '\n');
  const expired = write(path.join(dir, 'b'.repeat(64) + '.v2.jsonl'), '');
  const fresh = write(path.join(dir, 'c'.repeat(64) + '.v2.jsonl'), '');
  const resumed = write(path.join(dir, 'a'.repeat(64) + '.v2.jsonl'), JSON.stringify({
    session: 'legacy', at: now - 1000, phase: 'stop', version: 2,
  }) + '\n');
  const foreign = write(path.join(dir, 'user.jsonl'), 'other');
  const marker = write(path.join(root, 'cursor.enabled'), '');
  const script = write(path.join(root, 'session-pet-hook.ps1'), 'old script');
  const userFiles = ['.claude/projects/original.jsonl', '.codex/sessions/original.jsonl',
    'OpenBot/openbot.db', '.cursor/hooks.json'].map((name) => write(path.join(home, name), 'keep'));
  updateHookScript(root);
  assert.match(fs.readFileSync(script, 'utf8'), /save-prompts\.enabled/);
  assert.match(fs.readFileSync(legacy, 'utf8'), /old private request/);
  for (const includePrompts of [false, true]) {
    const [session] = readHookSessions(root, now, { includePrompts });
    assert.equal(session.title, 'Agent session');
    assert.equal(session.state, 'idle');
    assert.equal(session.prompt, null);
    assert.equal(session.cwd, undefined);
  }
  const old = new Date(now - RECENT_HISTORY_MS - 1000);
  for (const file of [expired, legacy]) fs.utimesSync(file, old, old);
  cleanHookLogs({ root, now });
  assert.equal(fs.existsSync(expired), false);
  assert.equal(fs.existsSync(legacy), true);
  assert.equal(fs.existsSync(fresh), true);
  cleanHookLogs({ root, clear: true });
  assert.equal(fs.existsSync(legacy), false);
  assert.equal(fs.existsSync(fresh), false);
  assert.equal(fs.existsSync(resumed), false);
  for (const file of [foreign, marker, script, ...userFiles]) assert.equal(fs.existsSync(file), true);
  for (const file of userFiles) assert.equal(fs.readFileSync(file, 'utf8'), 'keep');
});

test('narrowing the display window does not shorten hook retention', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-hook-age-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'hooks');
  const dir = path.join(root, 'cursor');
  const now = Date.now();
  fs.mkdirSync(dir, { recursive: true });
  const files = [59, 61, 181].map((minutes, index) => {
    const file = path.join(dir, String(index).repeat(64) + '.v2.jsonl');
    const at = now - minutes * 60_000;
    fs.writeFileSync(file, JSON.stringify({ session: String(minutes), at, phase: 'start' }) + '\n');
    fs.utimesSync(file, new Date(at), new Date(at));
    return file;
  });
  const read = (hours) => readHookSessions(root, now, { enabled: () => true, historyMs: hours * 3_600_000 })
    .map((session) => session.id).sort();
  assert.deepEqual(read(1), ['cursor:59']);
  cleanHookLogs({ root, now });
  assert.deepEqual(files.map((file) => fs.existsSync(file)), [true, true, false]);
  assert.deepEqual(read(3), ['cursor:59', 'cursor:61']);
});

test('configured Windows hooks feed Grok, Antigravity and Cursor sessions', { skip: process.platform !== 'win32' }, (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session pet events '));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const options = { home, root: path.join(home, 'app data') };
  const cursor = { conversation_id: 'shared-id', generation_id: 'a', workspace_roots: [home], model: 'composer' };
  const gemini = { conversationId: 'shared-id', cwd: home, modelName: 'gemini' };
  const grok = { sessionId: 'shared-id', promptId: 'b', cwd: home };
  const configs = {};
  for (const id of ['grok', 'gemini', 'cursor']) {
    configureHook(id, true, options);
    configureHook(id, true, options);
    configs[id] = JSON.parse(fs.readFileSync(configPath(id, home), 'utf8'));
  }
  assert.equal(configs.gemini['session-pet'].PreInvocation.length, 1);
  const send = (id, event, payload, extraEnv = {}) => {
    const group = configs[id].hooks ?? configs[id]['session-pet'];
    const [entry] = group[event];
    return JSON.parse(execSync((entry.hooks?.[0] ?? entry).command, {
      input: JSON.stringify(payload), windowsHide: true, env: { ...process.env, ...extraEnv },
    }));
  };
  const byId = (id, includePrompts = false) => readHookSessions(options.root, undefined, { includePrompts })
    .find((session) => session.tool === id);
  assert.deepEqual(send('cursor', 'beforeSubmitPrompt', {
    ...cursor, hook_event_name: 'beforeSubmitPrompt', prompt: '한글 요청',
  }), { continue: true });
  send('cursor', 'beforeSubmitPrompt', {
    ...cursor, conversation_id: 'grok-compat', hook_event_name: 'beforeSubmitPrompt',
  }, { GROK_HOOK_EVENT: 'user_prompt_submit' });
  send('gemini', 'PreInvocation', { ...gemini, hookEventName: 'PreInvocation', lastUserInput: 'Build tests' });
  send('gemini', 'PostToolUse', { ...gemini, hookEventName: 'PostToolUse', toolCall: { name: 'read_file' } });
  send('grok', 'UserPromptSubmit', { ...grok, hookEventName: 'user_prompt_submit', prompt: 'Fix tests' });
  assert.equal(readHookSessions(options.root).length, 3);
  for (const id of ['grok', 'gemini', 'cursor']) {
    const dir = path.join(options.root, id);
    const files = fs.readdirSync(dir);
    assert.equal(files.length, 1);
    const records = fs.readFileSync(path.join(dir, files[0]), 'utf8').trim().split('\n').map(JSON.parse);
    for (const record of records) {
      assert.deepEqual(Object.keys(record).sort(), ['at', 'generation', 'phase', 'session', 'version']);
    }
    assert.equal(byId(id).title, 'Agent session');
  }
  assert.equal(byId('gemini').state, 'working');
  assert.equal(byId('grok').state, 'working');

  send('grok', 'Notification', { ...grok, hookEventName: 'notification', notificationType: 'permission_prompt' });
  assert.equal(byId('grok').state, 'waiting');
  send('grok', 'StopCancelled', { ...grok, hookEventName: 'stop_cancelled', subagentType: 'child' });
  assert.equal(byId('grok').state, 'waiting');
  send('grok', 'PostToolUse', { ...grok, hookEventName: 'post_tool_use', toolName: 'Shell' });
  assert.equal(byId('grok').state, 'working');
  send('grok', 'StopCancelled', { ...grok, hookEventName: 'stop_cancelled' });
  assert.equal(byId('grok').state, 'idle');
  send('gemini', 'Stop', { ...gemini, hookEventName: 'Stop', fullyIdle: false });
  assert.equal(byId('gemini').state, 'working');
  assert.deepEqual(send('gemini', 'Stop', { ...gemini, hookEventName: 'Stop', fullyIdle: true }), { decision: 'stop' });
  assert.equal(byId('gemini').state, 'idle');
  send('cursor', 'stop', { ...cursor, hook_event_name: 'stop', status: 'aborted' });
  assert.equal(byId('cursor').state, 'idle');
  setHookPrompts(true, options.root);
  send('cursor', 'beforeSubmitPrompt', { ...cursor, hook_event_name: 'beforeSubmitPrompt', prompt: 'Opted-in request' });
  assert.equal(byId('cursor', true).prompt, 'Opted-in request');
  assert.equal(byId('cursor').prompt, null);
  setHookPrompts(false, options.root);
  send('cursor', 'beforeSubmitPrompt', { ...cursor, hook_event_name: 'beforeSubmitPrompt', prompt: 'Never saved' });
  assert.equal(byId('cursor', true).prompt, null);
  const [cursorLog] = fs.readdirSync(path.join(options.root, 'cursor'));
  assert.doesNotMatch(fs.readFileSync(path.join(options.root, 'cursor', cursorLog), 'utf8'), /Never saved/);
  configureHook('cursor', false, options);
  assert.equal(byId('cursor'), undefined);
});
