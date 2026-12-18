const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { readOpenBotSessions } = require('../src/providers/openbot');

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
    CREATE TABLE agent_usage_records (agent_id, turn_id, session_id, tokens_json);
    INSERT INTO projection_agents VALUES ('agent', '{"name":"Builder"}');
    INSERT INTO projection_threads VALUES ('chat', 'agent', 'Release', 'turn');
    INSERT INTO projection_provider_sessions VALUES ('provider', 'real-session', 'example-model');
    INSERT INTO agent_usage_records VALUES
      ('agent', 'turn', 'provider', '{"uncachedInput":10,"cachedInput":20,"cacheCreation":3,"output":4}'),
      ('agent', 'turn', 'provider', '{"uncachedInput":2,"cachedInput":4,"output":1}'),
      ('agent', 'turn', 'child-provider', '{"uncachedInput":500,"output":200}'),
      ('agent', 'old-turn', 'provider', '{"uncachedInput":500,"output":200}');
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
  // an older database without a cost column still reads tokens; cost is unknown
  assert.deepEqual(active.tokens, { input: 39, cached: 24, output: 5, costUsd: null, model: 'example-model' });

  db.prepare("INSERT INTO projection_thread_messages VALUES ('chat','turn','assistant',3,'question_prompt',?)")
    .run(JSON.stringify({ createdAt: now, questionPrompt: { requestId: 'question' } }));
  const [waiting] = readOpenBotSessions(providers, file);
  assert.equal(waiting.state, 'waiting');
  assert.equal(waiting.waitingFor, 'input needed');
  assert.equal(waiting.since, Date.parse(now));
  db.exec(`UPDATE projection_thread_messages SET message_json =
    json_set(message_json, '$.questionPrompt.resolution', json('{"status":"answered"}')) WHERE item_type = 'question_prompt'`);
  assert.equal(readOpenBotSessions(providers, file)[0].state, 'working');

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
  db.exec('UPDATE projection_agent_threads SET archived_at = NULL');
  const boundary = Date.now();
  for (const minutes of [59, 61]) {
    const stamp = new Date(boundary - minutes * 60_000).toISOString();
    db.prepare('UPDATE projection_turns SET started_at = ?').run(stamp);
    db.prepare("UPDATE projection_thread_messages SET message_json = json_set(message_json, '$.createdAt', ?)").run(stamp);
    assert.equal(readOpenBotSessions([], file, { now: boundary, historyMs: 3_600_000 }).length, minutes === 59 ? 1 : 0);
    assert.equal(readOpenBotSessions([], file, { now: boundary, historyMs: 10_800_000 }).length, 1);
  }
  db.close();
});

test('agents answering the same channel share one chick', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-openbot-'));
  const file = path.join(dir, 'openbot.db');
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); fs.unlinkSync(file); fs.rmdirSync(dir); });
  const now = new Date().toISOString();
  db.exec(`
    CREATE TABLE projection_threads (thread_id, agent_id, title, active_turn_id);
    CREATE TABLE projection_agents (agent_id, agent_json);
    CREATE TABLE projection_turns (thread_id, turn_id, status, started_at, completed_at, provider_session_id);
    CREATE TABLE projection_provider_sessions (id, external_session_id, model);
    CREATE TABLE projection_agent_threads (thread_id, archived_at);
    CREATE TABLE projection_thread_messages (thread_id, turn_id, author, ordinal, item_type, message_json);
    CREATE TABLE agent_usage_records (agent_id, turn_id, session_id, tokens_json, estimated_cost_usd);
    CREATE TABLE projection_channels (channel_id, channel_json);
    CREATE TABLE projection_channel_assignments (channel_id, assignment_json, task_id);
    CREATE TABLE projection_channel_tasks (task_id, task_json);
    INSERT INTO projection_agents VALUES ('a', '{"name":"BackEnd"}'), ('b', '{"name":"Frontend"}'), ('c', '{"name":"Solo"}');
    INSERT INTO projection_threads VALUES ('t1','a','Team','u1'), ('t2','b','Team','u2'), ('t3','c','Chat','u3'),
      ('t4','c','Delegated','u4');
    INSERT INTO projection_provider_sessions VALUES ('p1','real-1',NULL), ('p2','real-2',NULL), ('p4','real-4',NULL);
    INSERT INTO projection_turns VALUES ('t1','u1','running','${new Date(Date.now() - 1000).toISOString()}',NULL,'p1'),
      ('t2','u2','running','${now}',NULL,'p2'), ('t3','u3','running','${now}',NULL,NULL),
      ('t4','u4','running','${now}',NULL,'p4');
    INSERT INTO agent_usage_records VALUES ('a','u1','p1','{"uncachedInput":10,"output":1}',0.25),
      ('b','u2','p2','{"uncachedInput":5,"output":2}',0.5), ('c','u4','p4','{"uncachedInput":500,"output":200}',9);
    INSERT INTO projection_channels VALUES ('ch', '{"name":"Team"}');
    INSERT INTO projection_channel_tasks VALUES ('parent','{"parentTaskId":null}'), ('child','{"parentTaskId":"parent"}');
    INSERT INTO projection_channel_assignments VALUES ('ch','{"turnId":"u1"}','parent'),
      ('ch','{"turnId":"u2"}','parent'), ('ch','{"turnId":"u4"}','child');
    INSERT INTO projection_thread_messages VALUES
      ('t4','u4','user',1,NULL,'{"text":"Delegated prompt"}'),
      ('t4','u4','assistant',2,'question_prompt','{"questionPrompt":{"requestId":"delegated-question"}}');
  `);
  const list = readOpenBotSessions([], file);
  assert.equal(list.length, 2);
  const team = list.find((s) => s.id === 'openbot:channel:ch');
  assert.equal(team.title, 'Team · BackEnd, Frontend');
  assert.equal(team.state, 'working');
  assert.equal(team.prompt, null);
  // members on different models are added up in money
  assert.deepEqual(team.tokens, { input: 15, cached: 0, output: 3, costUsd: 0.75, model: null });
  assert.ok(list.find((s) => s.id === 'openbot:t3'));

  db.exec(`INSERT INTO projection_thread_messages VALUES
    ('t2','u2','assistant',1,'question_prompt','{"questionPrompt":{"requestId":"question"}}')`);
  const waitingTeam = readOpenBotSessions([], file).find((s) => s.id === team.id);
  assert.equal(waitingTeam.state, 'waiting');
  assert.deepEqual(waitingTeam.tokens, team.tokens);
  db.exec("UPDATE projection_thread_messages SET message_json = json_set(message_json, '$.questionPrompt.resolution', json('{}'))");

  db.exec(`
    UPDATE projection_turns SET status = 'completed' WHERE turn_id = 'u1';
    UPDATE projection_agents SET agent_json = json_set(agent_json, '$.hiddenAt', '2026-12-08')
      WHERE agent_id IN ('b', 'c');
  `);
  // An older user message does not make the selected background turn visible.
  db.exec(`INSERT INTO projection_thread_messages VALUES
    ('t3','old-turn','user',1,NULL,'{"text":"Earlier conversation"}')`);
  const remaining = readOpenBotSessions([], file);
  assert.deepEqual(remaining.map(({ id, state }) => ({ id, state })), [
    { id: 'openbot:channel:ch', state: 'working' },
  ]);

  await t.test('a routine-only turn from a hidden agent stays hidden', () => {
    db.exec(`INSERT INTO projection_thread_messages VALUES
      ('t3','u3','user',1,NULL,'{"source":"routine","text":"Scheduled run"}')`);
    assert.deepEqual(readOpenBotSessions([], file).map((s) => s.id), ['openbot:channel:ch']);
  });
  db.exec("DELETE FROM projection_thread_messages WHERE turn_id = 'u3'");

  // A direct message can have no text, for example if it only carries an attachment.
  db.exec(`INSERT INTO projection_thread_messages VALUES ('t3','u3','user',1,NULL,'{}')`);
  const direct = readOpenBotSessions([], file).find((s) => s.id === 'openbot:t3');
  assert.equal(direct?.state, 'working');
  db.prepare("UPDATE projection_turns SET status = 'completed', completed_at = ? WHERE turn_id = 'u3'").run(now);
  assert.equal(readOpenBotSessions([], file).find((s) => s.id === direct.id)?.state, 'idle');
  db.exec("DELETE FROM projection_thread_messages WHERE turn_id = 'u3'");

  db.prepare("UPDATE projection_turns SET status = 'completed', completed_at = ? WHERE turn_id = 'u2'").run(now);
  const [delegated] = readOpenBotSessions([], file);
  assert.equal(delegated.id, team.id);
  assert.equal(delegated.state, 'working');
  assert.equal(delegated.prompt, 'Delegated prompt');

  db.exec("UPDATE projection_turns SET started_at = '2020-01-01T00:00:00Z' WHERE turn_id = 'u4'");
  assert.equal(readOpenBotSessions([], file)[0].state, 'idle');
  db.prepare("INSERT INTO projection_thread_messages VALUES ('t4','u4','assistant',3,'plan',?)")
    .run(JSON.stringify({ createdAt: now }));
  assert.equal(readOpenBotSessions([], file)[0].state, 'working');
  db.prepare("UPDATE projection_turns SET status = 'completed', completed_at = ? WHERE turn_id = 'u4'").run(now);
  assert.equal(readOpenBotSessions([], file)[0].state, 'idle');
});

test('a channel shows direct work and counts more recent delegated activity', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-openbot-'));
  const file = path.join(dir, 'openbot.db');
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); fs.unlinkSync(file); fs.rmdirSync(dir); });
  const now = Date.now();
  const startedAt = new Date(now - 3 * 60_000).toISOString();
  const directActivity = new Date(now - 2 * 60_000).toISOString();
  const delegatedActivity = new Date(now - 5_000).toISOString();
  db.exec(`
    CREATE TABLE projection_threads (thread_id, agent_id, title, active_turn_id);
    CREATE TABLE projection_agents (agent_id, agent_json);
    CREATE TABLE projection_turns (thread_id, turn_id, status, started_at, completed_at, provider_session_id);
    CREATE TABLE projection_provider_sessions (id, external_session_id, model);
    CREATE TABLE projection_agent_threads (thread_id, archived_at);
    CREATE TABLE projection_thread_messages (thread_id, turn_id, author, ordinal, item_type, message_json);
    CREATE TABLE projection_channels (channel_id, channel_json);
    CREATE TABLE projection_channel_assignments (channel_id, assignment_json, task_id);
    CREATE TABLE projection_channel_tasks (task_id, task_json);
    INSERT INTO projection_agents VALUES ('a','{"name":"Lead"}'), ('b','{"name":"Helper"}');
    INSERT INTO projection_threads VALUES ('t1','a','Team','direct'), ('t2','b','Team','delegated');
    INSERT INTO projection_turns VALUES ('t1','direct','running','${startedAt}',NULL,NULL),
      ('t2','delegated','running','${startedAt}',NULL,NULL);
    INSERT INTO projection_channels VALUES ('ch','{"name":"Team"}');
    INSERT INTO projection_channel_tasks VALUES ('top','{"parentTaskId":null}'), ('sub','{"parentTaskId":"top"}');
    INSERT INTO projection_channel_assignments VALUES ('ch','{"turnId":"direct"}','top'),
      ('ch','{"turnId":"delegated"}','sub');
    INSERT INTO projection_thread_messages VALUES
      ('t1','direct','user',1,NULL,'{"text":"Direct prompt","createdAt":"${directActivity}"}'),
      ('t2','delegated','user',1,NULL,'{"text":"Delegated prompt","createdAt":"${delegatedActivity}"}');
  `);
  const [channel] = readOpenBotSessions([], file);
  assert.equal(channel.id, 'openbot:channel:ch');
  assert.equal(channel.state, 'working');
  assert.equal(channel.prompt, 'Direct prompt');
  assert.equal(channel.lastActivity, Date.parse(delegatedActivity));
});

test('an interrupted turn in a channel thread stays with the channel chick', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'session-pet-openbot-'));
  const file = path.join(dir, 'openbot.db');
  const db = new DatabaseSync(file);
  t.after(() => { db.close(); fs.unlinkSync(file); fs.rmdirSync(dir); });
  const recent = (min) => new Date(Date.now() - min * 60000).toISOString();
  db.exec(`
    CREATE TABLE projection_threads (thread_id, agent_id, title, active_turn_id);
    CREATE TABLE projection_agents (agent_id, agent_json);
    CREATE TABLE projection_turns (thread_id, turn_id, status, started_at, completed_at, provider_session_id);
    CREATE TABLE projection_provider_sessions (id, external_session_id, model);
    CREATE TABLE projection_agent_threads (thread_id, archived_at);
    CREATE TABLE projection_thread_messages (thread_id, turn_id, author, ordinal, item_type, message_json);
    CREATE TABLE agent_usage_records (agent_id, turn_id, session_id, tokens_json);
    CREATE TABLE projection_channels (channel_id, channel_json);
    CREATE TABLE projection_channel_assignments (channel_id, assignment_json, task_id);
    CREATE TABLE projection_channel_tasks (task_id, task_json);
    INSERT INTO projection_agents VALUES ('a', '{"name":"BackEnd"}'), ('b', '{"name":"Bug Fixer"}');
    INSERT INTO projection_threads VALUES ('t1','a','Team',NULL), ('t2','b','Team','w1');
    INSERT INTO projection_turns VALUES
      ('t1','old','completed','${recent(20)}','${recent(18)}',NULL),
      ('t1','cut','interrupted','${recent(6)}','${recent(5)}',NULL),
      ('t1','retry','completed','${recent(4)}','${recent(1)}',NULL),
      ('t2','w1','running','${recent(2)}',NULL,NULL);
    INSERT INTO projection_channels VALUES ('ch', '{"name":"Team"}');
    INSERT INTO projection_channel_tasks VALUES ('top','{"parentTaskId":null}'), ('sub','{"parentTaskId":"top"}'), ('mine','{"parentTaskId":null}');
    INSERT INTO projection_channel_assignments VALUES ('ch','{"turnId":"old"}','top'),
      ('ch','{"turnId":"retry"}','sub'), ('ch','{"turnId":"w1"}','mine');
  `);
  const list = readOpenBotSessions([], file);
  assert.deepEqual(list.map(({ id, state }) => ({ id, state })), [{ id: 'openbot:channel:ch', state: 'working' }]);
});
