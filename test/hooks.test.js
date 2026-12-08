const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execSync } = require('node:child_process');
const { configureHook, configPath, hookEnabled } = require('../src/providers/hooks/setup');
const { readHookSessions, sessionFromLines } = require('../src/providers/hooks/reader');

test('desktop hook setup preserves user settings and avoids duplicate entries', (t) => {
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
    { phase: 'start', generation: '2', at: 2, prompt: 'New request' },
    { phase: 'stop', generation: '1', at: 3 },
  ].map((event) => JSON.stringify({ session: 'same', ...event }));
  assert.equal(sessionFromLines(lines, 'cursor', 4).state, 'working');
  assert.equal(sessionFromLines(lines, 'cursor', 4).title, 'New request');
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
  const byId = (id) => readHookSessions(options.root).find((session) => session.tool === id);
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
  assert.equal(byId('cursor').title, '한글 요청');
  assert.equal(byId('gemini').activity, 'read_file');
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
  configureHook('cursor', false, options);
  assert.equal(byId('cursor'), undefined);
});
