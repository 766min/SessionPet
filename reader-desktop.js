const { readSessions: readClaudeSessions } = require('./reader');
const { readCodexSessions } = require('./reader-codex');
const { readOpenBotSessions } = require('./reader-openbot');
const { readHookSessions } = require('./reader-hooks');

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
