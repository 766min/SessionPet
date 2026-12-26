const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { partitionSessions, RECENT_HISTORY_MS } = require('../src/core/session-policy');

test('keeps a Claude pet visible when its process exits before the next history scan', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-handoff-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const modulePath = require.resolve('../src/providers/claude');
  delete require.cache[modulePath];
  t.after(() => { delete require.cache[modulePath]; });
  const { readSessions } = require(modulePath);
  const sessions = path.join(home, '.claude', 'sessions');
  const project = path.join(home, '.claude', 'projects', 'work');
  fs.mkdirSync(sessions, { recursive: true });
  fs.mkdirSync(project, { recursive: true });

  const now = Date.now();
  const poll = (time) => readSessions({ includeHistory: true, now: time });
  assert.deepEqual(poll(now), []);

  const activity = now + 1000;
  const live = path.join(sessions, process.pid + '.json');
  fs.writeFileSync(live, JSON.stringify({
    pid: process.pid, sessionId: 'short-turn', cwd: 'work',
    entrypoint: 'claude-vscode', status: 'busy', statusUpdatedAt: activity,
  }));
  fs.writeFileSync(path.join(project, 'short-turn.jsonl'), JSON.stringify({
    type: 'assistant', cwd: 'work', entrypoint: 'claude-vscode',
    timestamp: new Date(activity).toISOString(), message: { content: 'Done' },
  }) + '\n');
  assert.equal(poll(activity)[0]?.state, 'working');
  fs.unlinkSync(live);

  const stopped = activity + 1000;
  const result = partitionSessions(poll(stopped), stopped, () => false);
  assert.deepEqual(result.visible.map(({ state }) => state), ['idle']);
  assert.deepEqual(result.resting, []);
  const restAt = activity + 20 * 60 * 1000;
  assert.deepEqual(partitionSessions(poll(restAt), restAt, () => false).resting.map(({ id }) => id), ['short-turn']);
});

test('reads active work from the transcript and keeps parallel tools active until they finish', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-reader-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const { readSessions } = require('../src/providers/claude');
  const claude = path.join(home, '.claude');
  const project = path.join(claude, 'projects', 'work');
  const log = path.join(project, 'example.jsonl');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(path.join(claude, 'sessions'));
  fs.writeFileSync(path.join(claude, 'sessions', `${process.pid}.json`), JSON.stringify({
    pid: process.pid, sessionId: 'example', cwd: 'work', status: 'busy',
  }));

  const append = (type, ...content) => fs.appendFileSync(log, JSON.stringify({
    type, entrypoint: 'claude-vscode', message: { content },
  }) + '\n');
  const tool = (id, name, input = {}) => ({ type: 'tool_use', id, name, input });
  const result = (id) => ({ type: 'tool_result', tool_use_id: id, content: 'ok' });
  const current = () => readSessions()[0].current;

  append('assistant', { type: 'thinking' });
  assert.equal(current().kind, '생각');
  append('assistant', tool('memory', 'Read', { file_path: path.join(project, 'memory', 'notes.md') }),
    tool('mcp', 'mcp__local_api__get_status'));
  assert.deepEqual(current(), { kind: 'MCP', text: 'local api · get status' });
  append('user', result('mcp'));
  assert.deepEqual(current(), { kind: '메모리', text: 'Reading notes.md' });
  append('user', result('memory'));
  assert.equal(current().kind, '생각');

  append('assistant', tool('server', 'PowerShell', { command: 'Invoke-RestMethod https://example.test/jobs?token=private' }));
  assert.deepEqual(current(), { kind: '서버', text: 'Opening example.test' });
  append('user', result('server'));
  append('assistant', tool('local', 'Bash', { command: 'echo https://example.test' }));
  assert.equal(current().kind, '명령');

  const usage = (id, input, cached, output) => fs.appendFileSync(log, JSON.stringify({ type: 'assistant', message: {
    id, model: 'example-model', content: [], usage: {
      input_tokens: input, cache_creation_input_tokens: 3, cache_read_input_tokens: cached, output_tokens: output,
    },
  } }) + '\n');
  append('user', { type: 'text', text: 'Run tests' });
  usage('a', 2, 12, 1);
  usage('a', 2, 12, 2);
  append('user', result('local'));
  usage('b', 4, 0, 7);
  append('assistant', { type: 'text', text: 'Main answer' });
  for (const [type, message] of [
    ['user', { content: 'Child prompt' }],
    ['assistant', { id: 'child', usage: { input_tokens: 100, output_tokens: 100 }, content: [{ type: 'text', text: 'Child answer' }] }],
  ]) fs.appendFileSync(log, JSON.stringify({ type, isSidechain: true, message }) + '\n');
  assert.equal(readSessions()[0].prompt, 'Run tests');
  assert.equal(readSessions()[0].note, 'Main answer');
  assert.deepEqual(readSessions()[0].tokens, { input: 24, cached: 12, output: 9 });
  append('user', { type: 'text', text: 'Run tests' });
  assert.equal(readSessions()[0].tokens, null);

  const timestamp = new Date(Date.now() - 31 * 60 * 1000).toISOString();
  const closed = (id, entrypoint) => fs.writeFileSync(path.join(project, id + '.jsonl'), JSON.stringify({
    type: 'user', cwd: 'work', timestamp, entrypoint,
    message: { content: 'Recent conversation' },
  }) + '\n');
  closed('closed-session', 'claude-vscode');
  closed('managed-by-openbot', 'openbot');
  const subagents = path.join(project, 'example', 'subagents');
  fs.mkdirSync(subagents, { recursive: true });
  fs.writeFileSync(path.join(subagents, 'agent-child.jsonl'), JSON.stringify({
    type: 'user', cwd: 'work', timestamp, message: { content: 'Child prompt' },
  }) + '\n');
  const history = readSessions({ includeHistory: true });
  assert.deepEqual(history.map((s) => s.id), ['example', 'closed-session']);
  assert.equal(history[1].state, 'idle');
  assert.equal(history[1].since, Date.parse(timestamp));

  // Restoring an old chat refreshes its process status without adding a message.
  const now = Date.now();
  fs.writeFileSync(path.join(claude, 'sessions', `${process.pid}.json`), JSON.stringify({
    pid: process.pid, sessionId: 'closed-session', cwd: 'work', status: 'idle', statusUpdatedAt: now,
  }));
  const restored = readSessions()[0];
  assert.equal(restored.since, Date.parse(timestamp));
  assert.deepEqual(partitionSessions([restored], now, () => false).resting, [restored]);
  assert.deepEqual(partitionSessions([restored], Date.parse(timestamp) + RECENT_HISTORY_MS, () => false),
    { visible: [], resting: [] });

  // A session that asks the user something waits on the desktop, never in the basket, and keeps its model.
  fs.appendFileSync(path.join(project, 'closed-session.jsonl'), JSON.stringify({
    type: 'assistant', cwd: 'work', timestamp, gitBranch: 'feature/x', message: { model: 'example-model', content: [] },
  }) + '\n');
  const askedAt = now - 40 * 60 * 1000;
  fs.writeFileSync(path.join(claude, 'sessions', `${process.pid}.json`), JSON.stringify({
    pid: process.pid, sessionId: 'closed-session', cwd: 'work', status: 'waiting', waitingFor: 'input needed', statusUpdatedAt: askedAt,
  }));
  const waiting = readSessions()[0];
  assert.equal(waiting.state, 'waiting');
  assert.equal(waiting.waitingFor, 'input needed');
  assert.equal(waiting.since, askedAt);
  assert.equal(waiting.branch, 'feature/x');
  assert.equal(waiting.model, 'example-model');
  const expiry = Date.parse(timestamp) + RECENT_HISTORY_MS;
  assert.deepEqual(partitionSessions([waiting], expiry - 1, () => false),
    { visible: [waiting], resting: [] });
  assert.deepEqual(partitionSessions([waiting], expiry, () => false),
    { visible: [], resting: [] });

  const managedFile = path.join(project, 'managed-live.jsonl');
  closed('managed-live', 'openbot');
  fs.writeFileSync(path.join(claude, 'sessions', '1.json'), JSON.stringify({
    pid: process.pid, sessionId: 'managed-live', cwd: 'work', entrypoint: 'openbot', status: 'busy',
  }));
  const opens = [], openSync = fs.openSync;
  t.mock.method(fs, 'openSync', (file, ...args) => {
    opens.push(file);
    return openSync(file, ...args);
  });
  const directOnly = readSessions({ includeHistory: true });
  assert.ok(directOnly.every((s) => s.tool === 'claude-code'));
  assert.ok(!opens.includes(managedFile));
  opens.length = 0;
  fs.appendFileSync(path.join(project, 'closed-session.jsonl'), '\n');
  const openbotOnly = readSessions({ includeClaude: false, includeOpenBot: true, includeHistory: true });
  assert.deepEqual(openbotOnly.map((s) => s.id), ['managed-live']);
  assert.ok(opens.includes(managedFile));
  assert.ok(!opens.includes(path.join(project, 'closed-session.jsonl')));
});

test('Claude-only live details use the session list to identify Claude transcripts', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-claude-live-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const modulePath = require.resolve('../src/providers/claude');
  delete require.cache[modulePath];
  t.after(() => { delete require.cache[modulePath]; });
  const { readSessions } = require(modulePath);
  const claude = path.join(home, '.claude');
  const project = path.join(claude, 'projects', 'work');
  const sessions = path.join(claude, 'sessions');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(sessions);

  const transcript = [
    { type: 'user', message: { content: 'x'.repeat(17 * 1024) } },
    { type: 'user', message: { content: 'Continue testing' } },
    { type: 'assistant', message: {
      id: 'reply', model: 'example-model', usage: { input_tokens: 3, output_tokens: 2 },
      content: [{ type: 'tool_use', id: 'todo', name: 'TodoWrite', input: {
        todos: [{ content: 'Run tests', status: 'in_progress' }],
      } }],
    } },
  ].map((event) => JSON.stringify(event)).join('\n') + '\n';
  const readLive = (sessionId, entrypoint) => {
    fs.writeFileSync(path.join(sessions, `${process.pid}.json`), JSON.stringify({
      pid: process.pid, sessionId, cwd: 'work', status: 'busy', entrypoint,
    }));
    fs.writeFileSync(path.join(project, sessionId + '.jsonl'), transcript);
    return readSessions({ includeOpenBot: false })[0];
  };

  const direct = readLive('known-claude', 'cli');
  assert.equal(direct.prompt, 'Continue testing');
  assert.equal(direct.current.text, 'Updating the to-do list');
  assert.deepEqual(direct.progress, { done: 0, total: 1, current: 'Run tests' });
  assert.deepEqual(direct.tokens, { input: 3, cached: 0, output: 2 });

  const unknown = readLive('unknown-source');
  assert.equal(unknown.id, 'unknown-source');
  assert.equal(unknown.state, 'working');
  assert.equal(unknown.prompt, null);
  assert.equal(unknown.progress, null);
  assert.equal(unknown.tokens, null);
});

test('Claude-only history reads only a bounded prefix of unlisted OpenBot transcripts', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-claude-source-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const modulePath = require.resolve('../src/providers/claude');
  delete require.cache[modulePath];
  t.after(() => { delete require.cache[modulePath]; });
  const { readSessions } = require(modulePath);

  const project = path.join(home, '.claude', 'projects', 'work');
  fs.mkdirSync(project, { recursive: true });
  const timestamp = new Date().toISOString();
  const line = (entrypoint, content) => JSON.stringify({
    type: 'user', cwd: 'work', timestamp, entrypoint, message: { content },
  }) + '\n';
  const write = (id, body) => {
    const file = path.join(project, id + '.jsonl');
    fs.writeFileSync(file, body);
    return file;
  };
  const managed = line('openbot', 'Synthetic request');
  const padding = line(undefined, 'x'.repeat(2048));
  const small = write('managed-small', managed + padding);
  const large = write('managed-large', managed + padding.repeat(260));
  const lateSource = write('managed-late', padding.repeat(260) + managed);
  const unknown = write('older-unknown', padding);
  write('direct', line('claude-vscode', 'Known Claude session'));

  const openSync = fs.openSync;
  const readSync = fs.readSync;
  const opened = new Map();
  const reads = new Map();
  t.mock.method(fs, 'openSync', (file, ...args) => {
    const fd = openSync(file, ...args);
    opened.set(fd, file);
    return fd;
  });
  t.mock.method(fs, 'readSync', (fd, buffer, offset, length, position) => {
    const file = opened.get(fd);
    if (!reads.has(file)) reads.set(file, []);
    reads.get(file).push({ length, position });
    return readSync(fd, buffer, offset, length, position);
  });

  const ids = () => readSessions({ includeHistory: true }).map(({ id }) => id);
  const initialIds = ids();
  for (const file of [small, large, lateSource, unknown]) {
    const fileReads = reads.get(file);
    assert.ok(fileReads?.length, 'source probe should run');
    const limit = file === small || file === large ? 1024 : 16 * 1024;
    assert.ok(fileReads.every(({ length, position }) => position + length <= limit),
      path.basename(file) + ' must not reach the body read');
  }
  assert.deepEqual(initialIds, ['direct']);

  fs.appendFileSync(unknown, line('claude-vscode', 'Source recorded on later event'));
  assert.deepEqual(ids().sort(), ['direct', 'older-unknown']);
});

test('Claude history honors 59 and 61 minutes even while the file scan is cached', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-claude-age-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  delete require.cache[require.resolve('../src/providers/claude')];
  const { readSessions } = require('../src/providers/claude');
  const project = path.join(home, '.claude', 'projects', 'work');
  fs.mkdirSync(project, { recursive: true });
  const now = Date.now();
  for (const minutes of [59, 61]) {
    const date = new Date(now - minutes * 60_000);
    const log = path.join(project, `log-${minutes}.jsonl`);
    fs.writeFileSync(log, JSON.stringify({
      cwd: 'work', entrypoint: 'cli', timestamp: date.toISOString(),
      type: 'user', message: { content: 'Recent conversation' },
    }) + '\n');
    fs.utimesSync(log, date, date);
  }
  const read = (hours) => readSessions({ includeHistory: true, now, historyMs: hours * 3_600_000 }).map((s) => s.id);
  assert.deepEqual(read(1), ['log-59']);
  assert.deepEqual(read(3), ['log-59', 'log-61']);
});

test('a stale Claude Desktop chat stays in the basket until the conversation resumes', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-desktop-restart-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  t.mock.method(os, 'homedir', () => home);
  const modulePath = require.resolve('../src/providers/claude');
  delete require.cache[modulePath];
  t.after(() => { delete require.cache[modulePath]; });
  const { readSessions } = require(modulePath);
  const sessions = path.join(home, '.claude', 'sessions');
  const project = path.join(home, '.claude', 'projects', 'work');
  fs.mkdirSync(sessions, { recursive: true });
  fs.mkdirSync(project, { recursive: true });

  const now = Date.now();
  const live = path.join(sessions, process.pid + '.json');
  const log = path.join(project, 'desktop-chat.jsonl');
  const append = (timestamp) => fs.appendFileSync(log, JSON.stringify({
    type: 'user', cwd: 'work', entrypoint: 'claude-desktop',
    timestamp: new Date(timestamp).toISOString(), message: { content: 'Test prompt' },
  }) + '\n');
  const status = (state, timestamp) => fs.writeFileSync(live, JSON.stringify({
    pid: process.pid, sessionId: 'desktop-chat', cwd: 'work', entrypoint: 'claude-desktop',
    startedAt: now, status: state, statusUpdatedAt: timestamp,
  }));
  const poll = (time) => partitionSessions(readSessions({ now: time }), time, () => false);

  append(now - 21 * 60_000);
  status('busy', now);
  assert.deepEqual(poll(now).visible, []);
  assert.deepEqual(poll(now).resting.map(({ id }) => id), ['desktop-chat']);

  status('idle', now + 1000);
  assert.equal(poll(now + 1000).resting.length, 1);
  status('busy', now + 2000);
  append(now + 2000);
  assert.equal(poll(now + 2000).visible[0]?.state, 'working');
});

for (const { name, ids, current, metadata, visible, resting = [] } of [
  {
    name: 'a rewind keeps only the current Desktop pet',
    ids: ['first', 'second'], current: 'second',
    metadata: { cliSessionId: 'second', rewindEdges: [{ parent: 'first', child: 'second' }] },
    visible: ['second'],
  },
  {
    name: 'consecutive rewinds remove both earlier Desktop keys, including from the basket',
    ids: ['first', 'second', 'third'], current: 'third',
    metadata: { cliSessionId: 'third', rewindEdges: [
      { parent: 'second', child: 'third' }, { parent: 'first', child: 'second' },
    ] },
    visible: ['third'],
  },
  {
    name: 'a rewind preserves an independent Desktop chat with the same title and folder',
    ids: ['first', 'second', 'other'], current: 'second',
    metadata: { cliSessionId: 'second', rewindEdges: [{ parent: 'first', child: 'second' }] },
    visible: ['other', 'second'],
  },
  {
    name: 'missing Desktop metadata preserves recent history',
    ids: ['first', 'second'], current: 'second',
    visible: ['first', 'second'],
  },
  {
    name: 'invalid Desktop metadata preserves recent history',
    ids: ['first', 'second'], current: 'second', metadata: '{',
    visible: ['first', 'second'],
  },
  {
    name: 'a Desktop rewind still keeps one pet when only transcripts are available',
    ids: ['first', 'second'],
    metadata: { cliSessionId: 'second', rewindEdges: [{ parent: 'first', child: 'second' }] },
    visible: ['second'],
  },
  {
    name: 'an unreadable replacement does not hide the remaining Desktop history',
    ids: ['first'], metadata: { cliSessionId: 'second', rewindEdges: [{ parent: 'first', child: 'second' }] },
    visible: ['first'],
  },
  {
    name: 'a replacement process waits for real transcript activity before taking over',
    ids: ['first'], current: 'second',
    metadata: { cliSessionId: 'second', rewindEdges: [{ parent: 'first', child: 'second' }] },
    visible: ['first'],
  },
  {
    name: 'a malformed rewind cycle preserves recent history',
    ids: ['first', 'second'], current: 'second',
    metadata: { cliSessionId: 'second', rewindEdges: [
      { parent: 'first', child: 'second' }, { parent: 'second', child: 'first' },
    ] },
    visible: ['first', 'second'],
  },
]) {
  test(name, (t) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-desktop-rewind-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    t.mock.method(os, 'homedir', () => home);
    const savedLocalAppData = process.env.LOCALAPPDATA;
    const savedAppData = process.env.APPDATA;
    t.after(() => {
      if (savedLocalAppData === undefined) delete process.env.LOCALAPPDATA;
      else process.env.LOCALAPPDATA = savedLocalAppData;
      if (savedAppData === undefined) delete process.env.APPDATA;
      else process.env.APPDATA = savedAppData;
    });
    process.env.LOCALAPPDATA = path.join(home, 'Local');
    process.env.APPDATA = path.join(home, 'Roaming');
    const modulePath = require.resolve('../src/providers/claude');
    delete require.cache[modulePath];
    t.after(() => { delete require.cache[modulePath]; });
    const { readSessions } = require(modulePath);
    const sessions = path.join(home, '.claude', 'sessions');
    const project = path.join(home, '.claude', 'projects', 'work');
    const desktop = path.join(process.env.LOCALAPPDATA, 'Claude-Data', 'claude_pzs8sxrjxfjjc', 'claude-code-sessions');
    const account = path.join(desktop, 'organization', 'account');
    for (const directory of [sessions, project, account]) fs.mkdirSync(directory, { recursive: true });

    const now = Date.now();
    const writeTranscript = (id, index) => {
      const age = ids.length === 3 && current === 'third' && id === 'first' ? 25 * 60_000 : index * 1000;
      const date = new Date(now - age);
      const file = path.join(project, id + '.jsonl');
      fs.writeFileSync(file, [
        { type: 'user', cwd: 'work', entrypoint: 'claude-desktop', timestamp: date.toISOString(),
          message: { content: [{ type: 'text', text: 'Test prompt' }] } },
        { type: 'assistant', timestamp: date.toISOString(), message: {
          id: id + '-reply', model: 'test-model', usage: { input_tokens: 10 + index, output_tokens: 2 },
          content: [{ type: 'tool_use', name: 'TodoWrite', input: { todos: [{ content: id, status: 'in_progress' }] } }],
        } },
        { type: 'custom-title', customTitle: 'Same title' },
      ].map((event) => JSON.stringify(event) + '\n').join(''));
      fs.utimesSync(file, date, date);
    };
    ids.forEach(writeTranscript);
    if (current) fs.writeFileSync(path.join(sessions, process.pid + '.json'), JSON.stringify({
      pid: process.pid, sessionId: current, cwd: 'work', entrypoint: 'claude-desktop', status: 'busy', startedAt: now,
    }));
    if (metadata) fs.writeFileSync(path.join(account, 'local_chat.json'),
      typeof metadata === 'string' ? metadata : JSON.stringify(metadata));

    const result = readSessions({ includeHistory: true, now });
    const groups = partitionSessions(result, now, () => false);
    assert.deepEqual(groups.visible.map(({ id }) => id).sort(), visible);
    assert.deepEqual(groups.resting.map(({ id }) => id).sort(), resting);
    assert.ok(result.every(({ title }) => title === 'Same title'));
    for (const session of result) {
      assert.deepEqual(session.tokens, { input: 10 + ids.indexOf(session.id), cached: 0, output: 2 });
      assert.equal(session.progress.current, session.id);
    }
    if (current && !ids.includes(current)) {
      writeTranscript(current, ids.length);
      const settled = partitionSessions(readSessions({ includeHistory: true, now }), now, () => false);
      assert.deepEqual(settled.visible.map(({ id }) => id), [current]);
      assert.deepEqual(settled.resting, []);
    }
  });
}
