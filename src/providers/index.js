const { readSessions: readClaudeSessions } = require('./claude');
const { readCodexSessions, readCodexLimits } = require('./codex');
const { readOpenBotSessions } = require('./openbot');
const { readHookSessions } = require('./hooks/reader');

// sessions waiting for the user come first, then working ones, then resting ones
const rank = (s) => ({ waiting: 0, working: 1 })[s.state] ?? 2;

function readDesktopSessions() {
  const claude = readClaudeSessions({ includeOpenBot: true, includeHistory: true });
  const codex = readCodexSessions();
  const providers = [...claude, ...codex];
  const openbot = readOpenBotSessions(providers.filter((s) => s.tool === 'openbot'));
  return [...providers.filter((s) => s.tool !== 'openbot'), ...openbot, ...readHookSessions()].sort((a, b) => (
    rank(a) - rank(b) || b.since - a.since
  ));
}

// Account plan limits per tool id (null when the tool does not report them).
// The home screen asks every second, so the logs are read at most every 30 seconds.
let limitsCache = { at: 0, value: null };
function readPlanLimits(now = Date.now()) {
  if (limitsCache.value && now - limitsCache.at < 30000) return limitsCache.value;
  let codex = null;
  try { codex = readCodexLimits(now); } catch {}
  limitsCache = { at: now, value: { 'claude-code': null, codex, openbot: null } };
  return limitsCache.value;
}

module.exports = { readDesktopSessions, readPlanLimits };
