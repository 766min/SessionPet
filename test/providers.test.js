const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');

test('provider switches gate reads and suppress cached Codex limits', () => {
  const calls = [];
  const bot = { tool: 'openbot', id: 'managed', state: 'working', since: 2 };
  const direct = { tool: 'codex', id: 'direct', state: 'waiting', since: 1 };
  const limits = { plan: 'test' };
  const mocks = {
    '../core/session-policy': require('../src/core/session-policy'),
    './claude': { readSessions: (options) => { calls.push(['claude', { ...options }]); return []; } },
    './codex': {
      readCodexSessions: ({ includeCodex, includeOpenBot }) => {
        calls.push(['codex', includeCodex, includeOpenBot]);
        return [...(includeCodex ? [direct] : []), ...(includeOpenBot ? [bot] : [])];
      },
      readCodexLimits: (_now, { includeOpenBot }) => { calls.push(['limits', includeOpenBot]); return limits; },
    },
    './openbot': { readOpenBotSessions: (sessions, file) => {
      calls.push(['openbot', file, ...sessions.map((s) => s.id)]);
      return [{ ...bot, id: 'channel' }];
    } },
    './hooks/reader': { readHookSessions: (_root, _now, { enabled }) => {
      for (const id of ['grok', 'gemini', 'cursor']) if (enabled(id)) calls.push([id]);
      return [];
    } },
  };
  const filename = require.resolve('../src/providers');
  const module = { exports: {} };
  runInNewContext(readFileSync(filename, 'utf8'), { module, require: (id) => mocks[id] }, { filename });
  const { readDesktopSessions, readPlanLimits } = module.exports;
  const openBotFile = 'appData/OpenBot/openbot.db';
  const read = (...tools) => Array.from(readDesktopSessions({
    enabled: (tool) => tools.includes(tool), openBotFile, hookDirectory: 'hooks', now: 10, historyMs: 3_600_000,
  }), (s) => s.id);

  assert.deepEqual(read(), []);
  assert.deepEqual(calls, []);
  assert.deepEqual(read('codex'), ['direct']);
  assert.deepEqual(calls.splice(0), [['codex', true, false]]);
  assert.deepEqual(read('openbot'), ['channel']);
  assert.deepEqual(calls.splice(0), [
    ['claude', { includeClaude: false, includeOpenBot: true, includeHistory: false, now: 10, historyMs: 3_600_000 }],
    ['codex', false, true], ['openbot', openBotFile, 'managed'],
  ]);
  assert.deepEqual(read('codex', 'openbot', 'cursor'), ['direct', 'channel']);
  assert.deepEqual(calls.splice(0).map(([id]) => id), ['claude', 'codex', 'openbot', 'cursor']);

  assert.equal(readPlanLimits(100, { includeCodex: true, includeOpenBot: false }).codex, limits);
  assert.equal(readPlanLimits(101, { includeCodex: false }).codex, null);
  assert.deepEqual(calls.splice(0), [['limits', false]]);
  assert.equal(readPlanLimits(102, { includeCodex: true, includeOpenBot: false }).codex, limits);
  assert.deepEqual(calls, [['limits', false]]);
});
