const { readSessions: readClaudeSessions } = require('./claude');
const { readCodexSessions } = require('./codex');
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

module.exports = { readDesktopSessions };
