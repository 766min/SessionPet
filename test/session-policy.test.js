const assert = require('node:assert/strict');
const { test } = require('node:test');
const { partitionSessions } = require('../src/core/session-policy');

test('all skins use the same 30-minute basket rule', () => {
  const now = 100_000_000;
  const sessions = ['claude-code', 'codex', 'openbot', 'next-provider'].map((tool) => ({
    id: tool, tool, state: 'idle', since: now - 30 * 60 * 1000,
  }));
  assert.deepEqual(partitionSessions(sessions, now - 1, () => false), { visible: sessions, resting: [] });
  assert.deepEqual(partitionSessions(sessions, now, () => false), { visible: [], resting: sessions });
  sessions[1].state = 'working';
  assert.deepEqual(partitionSessions(sessions, now, (id) => id === 'openbot'), {
    visible: sessions.slice(1, 3), resting: [sessions[0], sessions[3]],
  });

  const expiry = sessions[0].since + 3 * 60 * 60 * 1000;
  assert.deepEqual(partitionSessions(sessions, expiry - 1, () => false), {
    visible: [sessions[1]], resting: [sessions[0], sessions[2], sessions[3]],
  });
  assert.deepEqual(partitionSessions(sessions, expiry, () => false), { visible: [sessions[1]], resting: [] });
  sessions[3].lastActivity = expiry - 1;
  assert.deepEqual(partitionSessions(sessions, expiry, () => false), { visible: [sessions[1]], resting: [sessions[3]] });
});
