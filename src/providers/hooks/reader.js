const fs = require('node:fs');
const path = require('node:path');
const { HOOK_PROVIDERS, hookRoot, hookEnabled } = require('./setup');
const { RECENT_HISTORY_MS } = require('../../core/session-policy');

const MAX_TAIL = 64 * 1024;
const STALE_WORK_MS = 30 * 60 * 1000;

function readTail(file, now) {
  const stat = fs.statSync(file);
  if (now - stat.mtimeMs >= RECENT_HISTORY_MS) return [];
  const start = Math.max(0, stat.size - MAX_TAIL);
  const buffer = Buffer.alloc(stat.size - start);
  const fd = fs.openSync(file, 'r');
  try {
    const bytes = fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8', 0, bytes).split('\n');
    if (start) lines.shift();
    lines.pop(); // Do not apply an event until its entire line is on disk.
    return lines;
  } finally {
    fs.closeSync(fd);
  }
}

function sessionFromLines(lines, tool, now) {
  let session, generation;
  for (const line of lines) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (!event || typeof event.session !== 'string' || !event.session
      || !Number.isSafeInteger(event.at) || event.at <= 0 || event.at > now
      || !['start', 'activity', 'waiting', 'stop'].includes(event.phase)) continue;
    if (session && (session.id !== `${tool}:${event.session}` || event.at < session.lastActivity)) continue;
    const turn = typeof event.generation === 'string' ? event.generation : null;
    if (event.phase !== 'start' && (!session || (turn && generation && turn !== generation))) continue;

    const state = { start: 'working', activity: 'working', waiting: 'waiting', stop: 'idle' }[event.phase];
    const text = (key) => typeof event[key] === 'string' && event[key] ? event[key] : null;
    const cwd = text('cwd') ?? session?.cwd ?? null;
    const project = cwd ? path.basename(cwd) : null;
    const prompt = text('prompt') ?? session?.prompt ?? null;
    const activity = state === 'working' ? text('activity') : null;
    if (event.phase === 'start') generation = turn;
    session = {
      id: `${tool}:${event.session}`, tool, state, cwd, project, prompt, activity,
      title: prompt?.split('\n')[0].slice(0, 72) || project || 'Agent session',
      model: text('model') ?? session?.model ?? null,
      since: session?.state === state ? session.since : event.at,
      lastActivity: event.at,
      waitingFor: state === 'waiting' ? 'permission' : null,
      current: activity ? { kind: '도구', text: activity } : null,
    };
  }
  // shortcut: a crashed agent may never send Stop, use a heartbeat when a provider exposes one.
  if (session?.state === 'working' && now - session.lastActivity >= STALE_WORK_MS) {
    session = { ...session, state: 'idle', since: session.lastActivity, activity: null, current: null };
  }
  return session;
}

function readHookSessions(root = hookRoot(), now = Date.now()) {
  const sessions = [];
  for (const tool of Object.keys(HOOK_PROVIDERS)) {
    if (!hookEnabled(tool, root)) continue;
    const dir = path.join(root, tool);
    let files;
    try { files = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const file of files) {
      if (!file.isFile() || !/^[0-9a-f]{64}\.jsonl$/i.test(file.name)) continue;
      try {
        const session = sessionFromLines(readTail(path.join(dir, file.name), now), tool, now);
        if (session && now - session.lastActivity < RECENT_HISTORY_MS) sessions.push(session);
      } catch { /* An unreadable hook file must not affect other providers. */ }
    }
  }
  return sessions;
}

module.exports = { readHookSessions, sessionFromLines };
