const REST_AFTER_MS = 20 * 60 * 1000;
const RECENT_HISTORY_MS = 3 * 60 * 60 * 1000;

function isRecentSession(session, now, historyMs = RECENT_HISTORY_MS) {
  return now - (session.lastActivity ?? session.since) < historyMs;
}

function partitionSessions(sessions, now, isOpen, historyMs) {
  const visible = [], resting = [];
  for (const session of sessions) {
    if (!isRecentSession(session, now, historyMs)) continue;
    const inBasket = session.state === 'idle' && now - session.since >= REST_AFTER_MS && !isOpen(session.id);
    (inBasket ? resting : visible).push(session);
  }
  return { visible, resting };
}

module.exports = { isRecentSession, partitionSessions, REST_AFTER_MS, RECENT_HISTORY_MS };
