const { readSessions: readClaudeSessions } = require('./claude');
const { readCodexSessions, readCodexLimits } = require('./codex');
const { readOpenBotSessions } = require('./openbot');
const { readHookSessions } = require('./hooks/reader');

// sessions waiting for the user come first, then working ones, then resting ones
const rank = (s) => ({ waiting: 0, working: 1 })[s.state] ?? 2;

function readDesktopSessions({ enabled = () => true, includeHookPrompts = false } = {}) {
  const includeClaude = enabled('claude-code');
  const includeCodex = enabled('codex');
  const includeOpenBot = enabled('openbot');
  const claude = includeClaude || includeOpenBot
    ? readClaudeSessions({ includeClaude, includeOpenBot, includeHistory: includeClaude }) : [];
  const codex = includeCodex || includeOpenBot ? readCodexSessions({ includeCodex, includeOpenBot }) : [];
  const providers = [...claude, ...codex];
  const openbot = includeOpenBot ? readOpenBotSessions(providers.filter((s) => s.tool === 'openbot')) : [];
  const hooks = readHookSessions(undefined, undefined, { enabled, includePrompts: includeHookPrompts });
  return [...providers.filter((s) => s.tool !== 'openbot' && enabled(s.tool)), ...openbot, ...hooks].sort((a, b) => (
    rank(a) - rank(b) || b.since - a.since
  ));
}

// Account plan limits per tool id (null when the tool does not report them).
// The home screen asks every second, so the logs are read at most every 30 seconds.
let limitsCache;
function readPlanLimits(now = Date.now(), { includeCodex = true, includeOpenBot = true } = {}) {
  const value = { 'claude-code': null, codex: null, openbot: null };
  if (!includeCodex) {
    limitsCache = null;
    return value;
  }
  if (limitsCache?.includeOpenBot === includeOpenBot && now - limitsCache.at < 30000) return limitsCache.value;
  let codex = null;
  try { codex = readCodexLimits(now, { includeOpenBot }); } catch {}
  limitsCache = { at: now, includeOpenBot, value: { ...value, codex } };
  return limitsCache.value;
}

module.exports = { readDesktopSessions, readPlanLimits };
