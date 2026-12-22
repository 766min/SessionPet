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
  const { readCodexSessions, readCodexLimits } = require('../src/providers/codex');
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
    append(id, 'unused', { padding: 'x'.repeat(4096) });
  }
  append('managed', 'event_msg', { type: 'token_count', rate_limits: {
    plan_type: 'test', primary: { window_minutes: 300, used_percent: 10, resets_at: Math.floor(now.getTime() / 1000) + 600 },
  } });
  const opened = new Map(), reads = [];
  const openSync = fs.openSync, readSync = fs.readSync;
  const open = t.mock.method(fs, 'openSync', (file, ...args) => {
    const fd = openSync(file, ...args);
    opened.set(fd, file);
    return fd;
  });
  const read = t.mock.method(fs, 'readSync', (fd, buffer, offset, length, position) => {
    reads.push({ file: opened.get(fd), length, position });
    return readSync(fd, buffer, offset, length, position);
  });
  for (const [tool, excluded] of [['codex', 'managed'], ['openbot', 'direct']]) {
    reads.length = 0;
    const sessions = readCodexSessions({ includeCodex: tool === 'codex', includeOpenBot: tool === 'openbot' });
    assert.deepEqual(sessions.map((s) => s.tool), [tool]);
    const excludedReads = reads.filter(({ file }) => file === path.join(dir, `rollout-${excluded}.jsonl`));
    assert.ok(excludedReads.every(({ length, position }) => length <= 1024 && position === 0));
    if (excluded === 'managed') assert.equal(excludedReads.length, 1, 'only the classification header is read');
  }
  assert.equal(readCodexLimits(now.getTime(), { includeOpenBot: false }), null);
  assert.equal(readCodexLimits(now.getTime()).plan, 'test');
  open.mock.restore();
  read.mock.restore();
  append('direct', 'event_msg', { type: 'item_completed', item: { type: 'UserMessage', content: [{ text: 'Run tests' }] } });
  append('child', 'session_meta', { id: 'child', cwd: home,
    source: { subagent: { thread_spawn: { parent_thread_id: 'direct', depth: 1 } } } });
  append('child', 'event_msg', { type: 'task_started' });
  append('child', 'event_msg', { type: 'task_complete', last_agent_message: 'Child answer' });
  append('child-marker', 'session_meta', { id: 'child-marker', cwd: home, thread_source: 'subagent' });
  assert.deepEqual(readCodexSessions().map((s) => s.id).sort(), ['codex:direct', 'codex:managed']);

  let byProvider = new Map(readCodexSessions().map((s) => [s.tool, s]));
  assert.equal(byProvider.get('codex').prompt, 'Run tests');
  assert.equal(byProvider.get('codex').state, 'working');
  assert.equal(byProvider.get('openbot').state, 'working');
  append('direct', 'response_item', { type: 'function_call', name: 'request_user_input', call_id: 'question' });
  append('direct', 'response_item', { type: 'function_call_output', call_id: 'unrelated' });
  const waiting = readCodexSessions().find((s) => s.tool === 'codex');
  assert.equal(waiting.state, 'waiting');
  assert.equal(waiting.waitingFor, 'input needed');
  assert.equal(waiting.since, now.getTime());
  append('direct', 'response_item', { type: 'function_call_output', call_id: 'question' });
  assert.equal(readCodexSessions().find((s) => s.tool === 'codex').state, 'working');
  append('direct', 'response_item', { type: 'function_call', name: 'request_user_input', call_id: 'cancelled' });
  append('direct', 'event_msg', { type: 'turn_aborted' });
  assert.equal(readCodexSessions().find((s) => s.tool === 'codex').state, 'idle');
  append('direct', 'event_msg', { type: 'task_started' });
  assert.equal(readCodexSessions().find((s) => s.tool === 'codex').state, 'working');
  const count = (total, input, cached, output) => append('direct', 'event_msg', { type: 'token_count', info: {
    total_token_usage: { total_tokens: total },
    last_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output },
  } });
  count(12, 10, 8, 2);
  count(12, 10, 8, 2);
  count(17, 4, 0, 1);
  append('direct', 'event_msg', { type: 'task_complete', last_agent_message: 'Main answer' });
  byProvider = new Map(readCodexSessions().map((s) => [s.tool, s]));
  assert.equal(byProvider.get('codex').state, 'idle');
  assert.equal(byProvider.get('codex').prompt, 'Run tests');
  assert.equal(byProvider.get('codex').note, 'Main answer');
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

test('Codex scans and returns only rollouts in the selected display window', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-codex-age-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  delete require.cache[require.resolve('../src/providers/codex')];
  const { readCodexSessions } = require('../src/providers/codex');
  const now = Date.now();
  for (const minutes of [59, 61]) {
    const date = new Date(now - minutes * 60_000);
    const dir = path.join(home, '.codex', 'sessions', String(date.getFullYear()),
      String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `rollout-${minutes}.jsonl`);
    fs.writeFileSync(file, JSON.stringify({
      timestamp: date.toISOString(), type: 'session_meta',
      payload: { id: String(minutes), originator: 'Codex Desktop', cwd: home, timestamp: date.toISOString() },
    }) + '\n');
    fs.utimesSync(file, date, date);
  }
  const read = (hours) => readCodexSessions({ now, historyMs: hours * 3_600_000 }).map((s) => s.id).sort();
  assert.deepEqual(read(1), ['codex:59']);
  assert.deepEqual(read(3), ['codex:59', 'codex:61']);
});

test('uses the actual completion time when a Codex rollout is rewritten', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-codex-rewrite-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  delete require.cache[require.resolve('../src/providers/codex')];
  const { readCodexSessions } = require('../src/providers/codex');
  const date = new Date();
  const now = date.getTime();
  const dir = path.join(home, '.codex', 'sessions', String(date.getFullYear()),
    String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'rollout-rewritten.jsonl');
  const statSync = fs.statSync;
  let reportedTime = now;
  t.mock.method(fs, 'statSync', (target, ...args) => {
    const stat = statSync(target, ...args);
    if (target === file) stat.mtimeMs = stat.ctimeMs = reportedTime;
    return stat;
  });
  const append = (type, payload) => fs.appendFileSync(file, JSON.stringify({
    timestamp: date.toISOString(), type, payload,
  }) + '\n');
  append('session_meta', { id: 'rewritten', cwd: home, originator: 'Codex Desktop' });
  append('event_msg', { type: 'task_started' });
  append('event_msg', { type: 'task_complete', completed_at: Math.floor(now / 1000) - 4 * 3600 });
  assert.deepEqual(readCodexSessions({ now }), []);
  const header = fs.readFileSync(file, 'utf8').split('\n')[0];
  const start = JSON.stringify({ timestamp: date.toISOString(), type: 'event_msg', payload: { type: 'task_started' } });
  fs.writeFileSync(file, header + '\n' + start + '\n');
  assert.equal(readCodexSessions({ now })[0]?.state, 'working');

  const finish = JSON.stringify({
    timestamp: date.toISOString(), type: 'event_msg',
    payload: { type: 'task_complete', completed_at: Math.floor(now / 1000) - 4 * 3600 },
  });
  const rewrite = (line, bytes) => {
    const log = [header, line, ''].join('\n');
    fs.writeFileSync(file, log + ' '.repeat(bytes - Buffer.byteLength(log) - 1) + '\n');
  };
  for (const bytes of [2048, 4096]) {
    rewrite(finish, bytes);
    assert.deepEqual(readCodexSessions({ now }), []);
    rewrite(start, bytes);
    assert.equal(readCodexSessions({ now })[0]?.state, 'working');
  }
  // An open writer may leave unchanged file times until its handle closes.
  reportedTime = now - 60_000;
  assert.equal(readCodexSessions({ now })[0]?.state, 'working');
  rewrite(finish, 4096);
  assert.equal(readCodexSessions({ now: now + 1000 })[0]?.state, 'working');
  assert.deepEqual(readCodexSessions({ now: now + 15_000 }), []);
});

for (const scenario of ['resumed', 'outside', 'archived', 'duplicate']) {
  test('Codex handles an extended Windows rollout path: ' + scenario, { skip: process.platform !== 'win32' }, (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-codex-path-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    t.mock.method(os, 'homedir', () => home);
    delete require.cache[require.resolve('../src/providers/codex')];
    const { readCodexSessions } = require('../src/providers/codex');
    const now = new Date(2026, 0, 15, 12).getTime();
    const recent = scenario === 'archived' || scenario === 'duplicate';
    const root = path.join(home, '.codex', scenario === 'outside' ? 'outside' : 'sessions');
    const dir = path.join(root, '2026', '01', recent ? '15' : '10');
    const file = path.join(dir, 'rollout-fixture.jsonl');
    const activity = new Date(now - 60_000);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, [
      { type: 'session_meta', payload: { id: 'fixture', originator: 'Codex Desktop', cwd: home } },
      { type: 'event_msg', payload: { type: 'task_started' } },
    ].map((row) => JSON.stringify({ ...row, timestamp: activity.toISOString() })).join('\n') + '\n');
    const mtime = recent ? activity : new Date(2026, 0, 10, 12);
    fs.utimesSync(file, mtime, mtime);
    const db = new DatabaseSync(path.join(home, '.codex', 'state_5.sqlite'));
    try {
      db.exec('CREATE TABLE threads (rollout_path TEXT, updated_at INTEGER, archived INTEGER)');
      const dbPath = recent ? path.join(dir.toUpperCase(), path.basename(file)) : file;
      db.prepare('INSERT INTO threads VALUES (?, ?, ?)').run(
        path.toNamespacedPath(dbPath), now / 1000, Number(scenario === 'archived'),
      );
    } finally {
      db.close();
    }
    const sessions = readCodexSessions({ now }).map(({ id, state, lastActivity }) => ({ id, state, lastActivity }));
    if (scenario === 'outside' || scenario === 'archived') {
      assert.deepEqual(sessions, []);
    } else {
      assert.deepEqual(sessions, [
        { id: 'codex:fixture', state: 'working', lastActivity: now },
      ]);
    }
  });
}
