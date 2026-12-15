const fs = require('node:fs');
const path = require('node:path');
const { HOOK_PROVIDERS, hookRoot, hookEnabled } = require('./setup');
const { isRecentSession, RECENT_HISTORY_MS } = require('../../core/session-policy');

const HOOK_RETENTION_MS = 3 * 60 * 60 * 1000;
const MAX_TAIL = 64 * 1024;
const STALE_WORK_MS = 30 * 60 * 1000;
const LOG_NAME = /^([0-9a-f]{64})(\.v2)?\.jsonl$/i;

function logDirectory(root, tool) {
  const dir = path.join(root, tool);
  for (const part of [path.dirname(root), root, dir]) {
    try {
      if (!fs.lstatSync(part).isDirectory()) return null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  return dir;
}

function cleanHookLogs({ root = hookRoot(), now = Date.now(), clear = false } = {}) {
  for (const tool of Object.keys(HOOK_PROVIDERS)) {
    const dir = logDirectory(root, tool);
    if (!dir) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const match = LOG_NAME.exec(entry.name);
      if (!entry.isFile() || !match || (!clear && !match[2])) continue;
      const file = path.join(dir, entry.name);
      try {
        const stat = fs.lstatSync(file);
        if (stat.isFile() && (clear || now - stat.mtimeMs >= HOOK_RETENTION_MS)) fs.unlinkSync(file);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
}

function readTail(file, stat) {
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

function sessionFromLines(lines, tool, now, { includePrompts = false } = {}) {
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
    const prompt = event.phase === 'start'
      ? (includePrompts && event.version === 2 && typeof event.prompt === 'string' ? event.prompt : null)
      : session?.prompt ?? null;
    if (event.phase === 'start') generation = turn;
    session = {
      id: `${tool}:${event.session}`, tool, state, prompt,
      title: prompt?.split('\n')[0].slice(0, 72) || 'Agent session',
      since: session?.state === state ? session.since : event.at,
      lastActivity: event.at,
      waitingFor: state === 'waiting' ? 'permission' : null,
    };
  }
  // shortcut: a crashed agent may never send Stop, use a heartbeat when a provider exposes one.
  if (session?.state === 'working' && now - session.lastActivity >= STALE_WORK_MS) {
    session = { ...session, state: 'idle', since: session.lastActivity };
  }
  return session;
}

function readHookSessions(root = hookRoot(), now = Date.now(), {
  enabled = (tool) => hookEnabled(tool, root), includePrompts = false, historyMs = RECENT_HISTORY_MS,
} = {}) {
  const sessions = [];
  for (const tool of Object.keys(HOOK_PROVIDERS)) {
    if (!enabled(tool)) continue;
    let dir, files;
    try {
      dir = logDirectory(root, tool);
      if (!dir) continue;
      files = fs.readdirSync(dir, { withFileTypes: true });
    } catch { continue; }
    const bySession = new Map();
    for (const entry of files) {
      const match = LOG_NAME.exec(entry.name);
      if (!entry.isFile() || !match) continue;
      const key = match[1].toLowerCase();
      if (!bySession.has(key)) bySession.set(key, []);
      bySession.get(key)[match[2] ? 1 : 0] = entry.name;
    }
    for (const logs of bySession.values()) {
      const files = logs.flatMap((name) => {
        const file = path.join(dir, name);
        try { return [{ file, stat: fs.statSync(file) }]; } catch { return []; }
      });
      if (!files.some(({ stat }) => now - stat.mtimeMs < historyMs)) continue;
      // A recent v2 event can depend on a legacy start from before the selected display window.
      const lines = files.flatMap(({ file, stat }) => {
        if (now - stat.mtimeMs >= HOOK_RETENTION_MS) return [];
        try { return readTail(file, stat); } catch { return []; }
      });
      const session = sessionFromLines(lines, tool, now, { includePrompts });
      if (session && isRecentSession(session, now, historyMs)) sessions.push(session);
    }
  }
  return sessions;
}

module.exports = { readHookSessions, sessionFromLines, cleanHookLogs };
