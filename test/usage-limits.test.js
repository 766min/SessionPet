const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeLimits } = require('../src/core/usage-limits');

const now = Date.UTC(2026, 11, 9, 12);
const hour = 60 * 60 * 1000;

test('a plan with 5-hour and weekly windows shows both, shortest first', () => {
  const limits = normalizeLimits({ plan: 'plus', checkedAt: now, windows: [
    { minutes: 10080, usedPercent: 42, resetsAt: now + 48 * hour },
    { minutes: 300, usedPercent: 3.04, resetsAt: now + 2 * hour },
  ] }, now);
  assert.deepEqual(limits.windows.map((w) => [w.id, w.usedPercent]), [['5h', 3], ['week', 42]]);
  assert.equal(limits.plan, 'plus');
});

test('a plan with only a weekly window shows the weekly one alone', () => {
  const limits = normalizeLimits({ plan: 'pro', windows: [{ minutes: 10080, usedPercent: 18, resetsAt: now + hour }] }, now);
  assert.deepEqual(limits.windows.map((w) => w.id), ['week']);
});

test('no reported windows (API key or a plan without limits) gives no bar at all', () => {
  assert.equal(normalizeLimits({ plan: null, windows: [] }, now), null);
  assert.equal(normalizeLimits(null, now), null);
  assert.equal(normalizeLimits({ windows: [{ minutes: 300, usedPercent: null }] }, now), null);
});

test('a window whose reset time has passed is dropped instead of showing an old number', () => {
  const limits = normalizeLimits({ windows: [
    { minutes: 300, usedPercent: 98, resetsAt: now - 1 },
    { minutes: 10080, usedPercent: 57, resetsAt: now + hour },
  ] }, now);
  assert.deepEqual(limits.windows.map((w) => w.id), ['week']);
});

test('used percent stays between 0 and 100', () => {
  const limits = normalizeLimits({ windows: [{ minutes: 300, usedPercent: 130, resetsAt: now + hour }] }, now);
  assert.equal(limits.windows[0].usedPercent, 100);
});
