const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');

test('local Codex logs distinguish direct sessions from OpenBot and stop animation after a turn ends', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-codex-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const { readCodexSessions } = require('./reader-codex');
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const date = String(now.getDate()).padStart(2, '0');
  const dir = path.join(home, '.codex', 'sessions', year, month, date);
  fs.mkdirSync(dir, { recursive: true });
  const append = (id, type, payload) => fs.appendFileSync(path.join(dir, `rollout-${id}.jsonl`), JSON.stringify({
    timestamp: now.toISOString(), type, payload,
  }) + '\n');
  for (const [id, originator] of [['direct', 'Codex Desktop'], ['managed', 'openbot']]) {
    append(id, 'session_meta', { id, originator, cwd: home, timestamp: now.toISOString() });
    append(id, 'event_msg', { type: 'task_started' });
  }
  append('direct', 'event_msg', { type: 'item_completed', item: { type: 'UserMessage', content: [{ text: 'Run tests' }] } });

  let byProvider = new Map(readCodexSessions().map((s) => [s.tool, s]));
  assert.equal(byProvider.get('codex').prompt, 'Run tests');
  assert.equal(byProvider.get('codex').state, 'working');
  assert.equal(byProvider.get('openbot').state, 'working');
  const count = (total, input, cached, output) => append('direct', 'event_msg', { type: 'token_count', info: {
    total_token_usage: { total_tokens: total },
    last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
  } });
  count(12, 10, 8, 2);
  count(12, 10, 8, 2);
  count(17, 4, 0, 1);
  append('direct', 'event_msg', { type: 'task_complete' });
  byProvider = new Map(readCodexSessions().map((s) => [s.tool, s]));
  assert.equal(byProvider.get('codex').state, 'idle');
  assert.deepEqual(byProvider.get('codex').tokens, { input: 14, cached: 8, output: 3 });
  assert.equal(byProvider.get('openbot').state, 'working');
  append('direct', 'event_msg', { type: 'task_started' });
  count(17, 4, 0, 1);
  assert.equal(readCodexSessions().find((s) => s.tool === 'codex').tokens, null);
  count(25, 6, 4, 2);
  assert.deepEqual(readCodexSessions().find((s) => s.tool === 'codex').tokens, { input: 6, cached: 4, output: 2 });

  // A resumed Desktop session still lives in its original dated folder on Windows.
  const oldDir = path.join(home, '.codex', 'sessions', '2000', '01', '01');
  fs.mkdirSync(oldDir, { recursive: true });
  const oldFile = path.join(oldDir, 'rollout-resumed.jsonl');
  const old = new Date('2000-01-01T00:00:00.000Z');
  const start = { timestamp: now.toISOString(), type: 'event_msg', payload: { type: 'task_started' } };
  fs.writeFileSync(oldFile, [
    { timestamp: old.toISOString(), type: 'session_meta', payload: { id: 'resumed', originator: 'Codex Desktop', cwd: home } },
    start,
  ].map((row) => JSON.stringify(row) + '\n').join(''));
  fs.utimesSync(oldFile, old, old);
  const db = new DatabaseSync(path.join(home, '.codex', 'state_5.sqlite'));
  db.exec('CREATE TABLE threads (rollout_path TEXT, updated_at INTEGER, archived INTEGER)');
  db.prepare('INSERT INTO threads VALUES (?, ?, 0)').run(oldFile, Math.floor(now.getTime() / 1000));
  assert.equal(readCodexSessions().find((s) => s.id === 'codex:resumed')?.state, 'working');
  fs.appendFileSync(oldFile, JSON.stringify({ ...start, payload: { type: 'task_complete' } }) + '\n');
  fs.utimesSync(oldFile, old, old);
  assert.equal(readCodexSessions().find((s) => s.id === 'codex:resumed')?.state, 'idle');
  db.prepare('UPDATE threads SET updated_at = ?').run(Math.floor(now.getTime() / 1000) - 31 * 60);
  assert.equal(readCodexSessions().find((s) => s.id === 'codex:resumed')?.state, 'idle');
  db.exec('UPDATE threads SET archived = 1');
  db.close();
  assert.equal(readCodexSessions().some((s) => s.id === 'codex:resumed'), false);
});
