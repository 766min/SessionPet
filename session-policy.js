const REST_AFTER_MS = 30 * 60 * 1000;
const RECENT_HISTORY_MS = 24 * 60 * 60 * 1000;

function isRecentSession(session, now) {
  return session.state === 'working' || now - (session.lastActivity ?? session.since) < RECENT_HISTORY_MS;
}

function partitionSessions(sessions, now, isOpen) {
  const visible = [], resting = [];
  for (const session of sessions) {
    if (!isRecentSession(session, now)) continue;
    const inBasket = session.state === 'idle' && now - session.since >= REST_AFTER_MS && !isOpen(session.id);
    (inBasket ? resting : visible).push(session);
  }
  return { visible, resting };
}

module.exports = { isRecentSession, partitionSessions, RECENT_HISTORY_MS };
