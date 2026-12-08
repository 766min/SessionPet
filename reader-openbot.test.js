const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { readOpenBotSessions } = require('./reader-openbot');

test('OpenBot owns session identity and activity state even when Codex supplies the details', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-openbot-'));
  const file = path.join(dir, 'openbot.db');
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE projection_threads (thread_id, agent_id, title, active_turn_id);
    CREATE TABLE projection_agents (agent_id, agent_json);
    CREATE TABLE projection_turns (thread_id, turn_id, status, started_at, completed_at, provider_session_id);
    CREATE TABLE projection_provider_sessions (id, external_session_id, model);
    CREATE TABLE projection_agent_threads (thread_id, archived_at);
    CREATE TABLE projection_thread_messages (thread_id, turn_id, author, ordinal, item_type, message_json);
    CREATE TABLE agent_usage_records (agent_id, turn_id, tokens_json);
    INSERT INTO projection_agents VALUES ('agent', '{"name":"Builder"}');
    INSERT INTO projection_threads VALUES ('chat', 'agent', 'Release', 'turn');
    INSERT INTO projection_provider_sessions VALUES ('provider', 'real-session', 'example-model');
    INSERT INTO agent_usage_records VALUES
      ('agent', 'turn', '{"uncachedInput":10,"cachedInput":20,"cacheCreation":3,"output":4}'),
      ('agent', 'turn', '{"uncachedInput":2,"cachedInput":4,"output":1}'),
      ('agent', 'old-turn', '{"uncachedInput":500,"output":200}');
    INSERT INTO projection_thread_messages VALUES ('chat','turn','user',1,NULL,'{"text":"Prepare release"}');
    INSERT INTO projection_thread_messages VALUES ('chat','turn','assistant',2,'plan',
      '{"plan":{"steps":[{"step":"Run tests","status":"in_progress"},{"step":"Build","status":"completed"}]}}');
  `);
  const now = new Date().toISOString();
  db.prepare("INSERT INTO projection_turns VALUES ('chat','turn','running',?,NULL,'provider')").run(now);
  const providers = [{ id: 'codex:real-session', state: 'idle', note: 'Build completed.' }];
  const [active] = readOpenBotSessions(providers, file);
  assert.equal(active.id, 'openbot:chat');
  assert.equal(active.tool, 'openbot');
  assert.equal(active.state, 'working');
  assert.equal(active.prompt, 'Prepare release');
  assert.deepEqual(active.progress, { done: 1, total: 2, current: 'Run tests' });
  assert.deepEqual(active.tokens, { input: 39, cached: 24, output: 5, model: 'example-model' });

  db.prepare("UPDATE projection_turns SET status = 'completed', completed_at = ?").run(now);
  const [idle] = readOpenBotSessions(providers, file);
  assert.equal(idle.id, active.id);
  assert.equal(idle.state, 'idle');
  assert.equal(idle.since, Date.parse(now));
  assert.deepEqual(idle.tokens, active.tokens);
  db.exec('UPDATE projection_threads SET active_turn_id = NULL');
  assert.equal(readOpenBotSessions(providers, file)[0]?.state, 'idle');
  db.exec("UPDATE projection_threads SET active_turn_id = 'turn'; UPDATE projection_turns SET status = 'running'; INSERT INTO projection_agent_threads VALUES ('chat','2026-12-07')");
  assert.deepEqual(readOpenBotSessions(providers, file), []);
  db.close();
});

test('agents answering the same channel share one chick', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-openbot-'));
  const file = path.join(dir, 'openbot.db');
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); fs.unlinkSync(file); fs.rmdirSync(dir); });
  db.exec(`
    CREATE TABLE projection_threads (thread_id, agent_id, title, active_turn_id);
    CREATE TABLE projection_agents (agent_id, agent_json);
    CREATE TABLE projection_turns (thread_id, turn_id, status, started_at, completed_at, provider_session_id);
    CREATE TABLE projection_provider_sessions (id, external_session_id, model);
    CREATE TABLE projection_agent_threads (thread_id, archived_at);
    CREATE TABLE projection_thread_messages (thread_id, turn_id, author, ordinal, item_type, message_json);
    CREATE TABLE agent_usage_records (agent_id, turn_id, tokens_json);
    CREATE TABLE projection_channels (channel_id, channel_json);
    CREATE TABLE projection_channel_assignments (channel_id, assignment_json);
    INSERT INTO projection_agents VALUES ('a', '{"name":"BackEnd"}'), ('b', '{"name":"Frontend"}'), ('c', '{"name":"Solo"}');
    INSERT INTO projection_threads VALUES ('t1','a','Team','u1'), ('t2','b','Team','u2'), ('t3','c','Chat','u3');
    INSERT INTO projection_turns VALUES ('t1','u1','running','2026-12-08T01:00:00Z',NULL,NULL),
      ('t2','u2','running','2026-12-08T01:00:05Z',NULL,NULL), ('t3','u3','running','2026-12-08T01:00:09Z',NULL,NULL);
    INSERT INTO agent_usage_records VALUES ('a','u1','{"uncachedInput":10,"output":1}'), ('b','u2','{"uncachedInput":5,"output":2}');
    INSERT INTO projection_channels VALUES ('ch', '{"name":"Team"}');
    INSERT INTO projection_channel_assignments VALUES ('ch','{"turnId":"u1"}'), ('ch','{"turnId":"u2"}');
  `);
  const list = readOpenBotSessions([], file);
  assert.equal(list.length, 2);
  const team = list.find((s) => s.id === 'openbot:channel:ch');
  assert.equal(team.title, 'Team · BackEnd, Frontend');
  assert.deepEqual(team.tokens, { input: 15, cached: 0, output: 3, model: null });
  assert.ok(list.find((s) => s.id === 'openbot:t3'));

  db.exec(`
    UPDATE projection_turns SET status = 'completed' WHERE turn_id = 'u1';
    UPDATE projection_agents SET agent_json = json_set(agent_json, '$.hiddenAt', '2026-12-08')
      WHERE agent_id IN ('b', 'c');
  `);
  const remaining = readOpenBotSessions([], file);
  assert.deepEqual(remaining.map(({ id, state }) => ({ id, state })), [
    { id: 'openbot:channel:ch', state: 'working' },
  ]);
});
