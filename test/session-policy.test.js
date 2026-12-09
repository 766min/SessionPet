const assert = require('node:assert/strict');
const { test } = require('node:test');
const { partitionSessions, REST_AFTER_MS } = require('../src/core/session-policy');

test('resting 20 minutes moves a pet to the basket', () => {
  assert.equal(REST_AFTER_MS, 20 * 60 * 1000);
});

test('all skins use the same basket rule', () => {
  const now = 100_000_000;
  const sessions = ['claude-code', 'codex', 'openbot', 'next-provider'].map((tool) => ({
    id: tool, tool, state: 'idle', since: now - REST_AFTER_MS,
  }));
  assert.deepEqual(partitionSessions(sessions, now - 1, () => false), { visible: sessions, resting: [] });
  assert.deepEqual(partitionSessions(sessions, now, () => false), { visible: [], resting: sessions });
  sessions[1].state = 'working';
  assert.deepEqual(partitionSessions(sessions, now, (id) => id === 'openbot'), {
    visible: sessions.slice(1, 3), resting: [sessions[0], sessions[3]],
  });

  const expiry = sessions[0].since + 3 * 60 * 60 * 1000;
  sessions[2].state = 'waiting';
  assert.deepEqual(partitionSessions(sessions, expiry - 1, () => false), {
    visible: sessions.slice(1, 3), resting: [sessions[0], sessions[3]],
  });
  assert.deepEqual(partitionSessions(sessions, expiry, () => false), { visible: [], resting: [] });
  sessions[1].lastActivity = expiry - 1;
  sessions[3].lastActivity = expiry - 1;
  assert.deepEqual(partitionSessions(sessions, expiry, () => false), { visible: [sessions[1]], resting: [sessions[3]] });
});
