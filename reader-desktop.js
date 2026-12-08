const { readSessions: readClaudeSessions } = require('./reader');
const { readCodexSessions } = require('./reader-codex');
const { readOpenBotSessions } = require('./reader-openbot');

function readDesktopSessions() {
  const claude = readClaudeSessions({ includeOpenBot: true, includeHistory: true });
  const codex = readCodexSessions();
  const providers = [...claude, ...codex];
  const openbot = readOpenBotSessions(providers.filter((s) => s.tool === 'openbot'));
  return [...providers.filter((s) => s.tool !== 'openbot'), ...openbot].sort((a, b) => (
    Number(b.state === 'working') - Number(a.state === 'working') || b.since - a.since
  ));
}

module.exports = { readDesktopSessions };
