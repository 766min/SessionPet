// Reads Codex sessions from ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl.
// The local thread index locates recently used logs, including resumed older
// sessions. A session counts as working while a turn is started
// but not completed. Sessions started by OpenBot (originator "openbot") are
// reported as tool "openbot"; the rest as tool "codex".
// Output uses the same shape as reader.js.
const fs = require('fs');
const { createHash } = require('node:crypto');
const os = require('os');
const path = require('path');

const ROOT = path.join(os.homedir(), '.codex');
const SESS = path.join(ROOT, 'sessions');
const INDEX = path.join(ROOT, 'session_index.jsonl');
const STATE_DB = path.join(ROOT, 'state_5.sqlite');
const { isRecentSession, RECENT_HISTORY_MS } = require('../core/session-policy');
const { normalizeLimits } = require('../core/usage-limits');
const { branchOf } = require('./git-branch');
const STALE_MIN = 20;       // a "working" turn with no log writes for 20 minutes is treated as stopped
const TAIL = 1024 * 1024;
const ROLLOUT_RECHECK_MS = 15_000;

const files = new Map();    // file -> state
let agentNames = {};
try { agentNames = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'agents.json'), 'utf8').replace(/^﻿/, '')); } catch {}

const short = (s, n = 60) => {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

function agentName(cwd) {
  const m = String(cwd || '').match(/agent-[0-9a-f-]{36}/i);
  return m ? agentNames[m[0]] || null : null;
}

// OpenBot wraps the real request in system blocks; keep the person's words
function cleanPrompt(t) {
  t = String(t || '');
  const a = t.match(/Current assignment(?:, again)?:\s*\n([\s\S]*?)(?:\n\s*\n|\nExpected result:|$)/);
  if (a) return a[1];
  t = t.replace(/<([a-z_]+)[^>]*>[\s\S]*?<\/\1>/gi, '').trim();
  return t.startsWith('<') ? '' : t;
}

function cmdStep(command) {
  const c = Array.isArray(command) ? command[command.length - 1] : String(command || '');
  const server = /\b(ssh|scp|curl|wget|Invoke-WebRequest|Invoke-RestMethod|gh api|psql|mysql|redis-cli|kubectl|docker exec)\b|https?:\/\//i.test(c);
  return { kind: server ? '서버' : '명령', text: short(c, 44) };
}
const MEMORY_RE = /memor|remember|forget|recall/i;

function itemStep(it) {
  switch (it.type) {
    case 'CommandExecution': return cmdStep(it.command);
    case 'FileChange': {
      const names = Object.keys(it.changes || {}).map((p) => path.basename(p));
      return { kind: names.some((n) => /^(AGENTS|CLAUDE|MEMORY)\.md$/i.test(n)) ? '메모리' : '수정', text: short(`Editing ${names.join(', ')}`, 44) };
    }
    case 'McpToolCall': case 'DynamicToolCall': {
      const server = it.server || it.namespace || 'mcp';
      const tool = String(it.tool || '');
      if (server === 'openbot' && tool === 'tool_call' && it.arguments?.name) {
        const n = String(it.arguments.name).replace(/^openbot[._]/, '');
        return { kind: MEMORY_RE.test(n) ? '메모리' : 'MCP', text: `openbot · ${n.replace(/_/g, ' ')}` };
      }
      return { kind: MEMORY_RE.test(tool) ? '메모리' : 'MCP', text: `${server.replace(/_/g, ' ')} · ${tool.replace(/_/g, ' ')}` };
    }
    case 'WebSearch': return { kind: '웹', text: `Searching the web: ${short(it.query || it.action?.query, 30)}` };
    case 'ImageView': return { kind: '읽기', text: `Viewing ${path.basename(String(it.path || 'image'))}` };
    default: return null;
  }
}

function addStep(st, step) {
  st.cur = step;
  const last = st.steps[st.steps.length - 1];
  if (!last || last.text !== step.text || last.kind !== step.kind) st.steps.push(step);
  if (st.steps.length > 4) st.steps.shift();
}

function apply(st, o, t) {
  const p = o.payload || {};
  st.lastActivity = Math.max(st.lastActivity || 0, t || 0);
  if (o.type === 'session_meta') {
    st.subagent ||= p.source?.subagent != null || p.thread_source === 'subagent';
    st.id = p.id || p.session_id; st.cwd = p.cwd; st.originator = p.originator; st.startedAt = Date.parse(p.timestamp) || t;
    return;
  }
  if (o.type === 'turn_context') { if (p.model) st.model = p.model; return; }
  if (o.type === 'event_msg') {
    if (p.type === 'task_started') {
      st.working = true;
      st.since = t;
      st.completedAt = null;
      st.steps = [];
      st.note = null;
      st.cur = { kind: '생각', text: 'Reading the request' };
    } else if (p.type === 'task_complete' || p.type === 'turn_aborted') {
      st.working = false;
      // Rewritten rollouts can have new event timestamps for completed turns.
      st.completedAt = Number.isSafeInteger(p.completed_at) && p.completed_at > 0 ? p.completed_at * 1000 : null;
      st.since = st.completedAt || t;
      st.cur = null;
      if (p.last_agent_message) st.note = short(p.last_agent_message, 240);
    }
    else if (p.type === 'item_completed' && p.item) {
      const it = p.item;
      if (it.type === 'UserMessage') {
        const text = (it.content || []).map((c) => c.text || '').join('\n');
        const q = short(cleanPrompt(text), 320);
        if (q) st.prompt = q;
      } else if (it.type === 'AgentMessage') {
        const text = (it.content || []).map((c) => c.text || '').join(' ');
        if (text.trim()) { st.note = short(text, 240); st.cur = { kind: '답변', text: 'Writing a reply' }; }
      } else if (it.type === 'Reasoning') {
        st.cur = { kind: '생각', text: 'Thinking' };
      } else {
        const step = itemStep(it);
        if (step) addStep(st, step);
      }
    }
    // shortcut: if the turn start is outside the initial log tail, wait for the next turn.
    if (p.type === 'task_started') {
      st.inputRequests?.clear();
      st.tokens = null;
      st.sawTurnStart = true;
    }
    if (!st.working) st.inputRequests?.clear();
    if (p.type === 'token_count' && p.info?.last_token_usage) {
      const { input_tokens: input, cached_input_tokens: cached = 0, output_tokens: output } = p.info.last_token_usage;
      const total = p.info.total_token_usage?.total_tokens;
      if (Number.isSafeInteger(total) && total !== st.lastTokenTotal &&
          st.sawTurnStart && [input, cached, output].every(Number.isSafeInteger)) {
        st.tokens ??= { input: 0, cached: 0, output: 0 };
        st.tokens.input += input;
        st.tokens.cached += cached;
        st.tokens.output += output;
      }
      if (Number.isSafeInteger(total)) st.lastTokenTotal = total;
    }
    return;
  }
  if (o.type !== 'response_item') return;
  if (p.type === 'function_call' && p.name === 'request_user_input' && typeof p.call_id === 'string' && p.call_id) {
    st.inputRequests ??= new Map();
    st.inputRequests.set(p.call_id, t);
  } else if (p.type === 'function_call_output') {
    st.inputRequests?.delete(p.call_id);
  }
  // plan updates (Codex's to-do list), either as a direct call or inside a code-mode script
  if (p.type === 'function_call' || p.type === 'custom_tool_call') {
    let plan = null;
    if (p.name === 'update_plan') { try { plan = JSON.parse(p.arguments).plan; } catch {} }
    else if (typeof p.input === 'string' && p.input.includes('update_plan')) {
      const re = /step\s*:\s*"([^"]+)"\s*,\s*status\s*:\s*"(\w+)"/g; let m; plan = [];
      while ((m = re.exec(p.input))) plan.push({ step: m[1], status: m[2] });
    }
    if (plan && plan.length) st.plan = plan.map((x) => ({ text: x.step, status: x.status }));
  }
}

function sessionMeta(file, size) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const chunks = [];
      const scanLimit = Math.min(size, 64 * 1024);
      for (let offset = 0; offset < scanLimit;) {
        const chunk = Buffer.alloc(Math.min(1024, scanLimit - offset));
        const count = fs.readSync(fd, chunk, 0, chunk.length, offset);
        if (!count) break;
        const newline = chunk.subarray(0, count).indexOf(10);
        chunks.push(chunk.subarray(0, newline < 0 ? count : newline));
        if (newline >= 0) break;
        offset += count;
      }
      const meta = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      return meta.type === 'session_meta' ? meta : null;
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

function selected(state, includeCodex, includeOpenBot) {
  return state.originator === 'openbot' ? includeOpenBot : includeCodex;
}

function rolloutFingerprint(fd, end) {
  const start = Math.max(0, end - TAIL);
  const bytes = Buffer.alloc(end - start);
  const count = fs.readSync(fd, bytes, 0, bytes.length, start);
  return createHash('sha256').update(bytes.subarray(0, count)).digest('hex');
}

function read(file, includeCodex, includeOpenBot, now) {
  let st = files.get(file);
  let stat;
  try { stat = fs.statSync(file); } catch { return null; }
  const { size, mtimeMs, ctimeMs, ino, dev } = stat;
  const sameFile = st?.stat?.ino === ino && st?.stat?.dev === dev;
  const allowed = (s) => !s.subagent && selected(s, includeCodex, includeOpenBot)
    && (s.id || (includeCodex && includeOpenBot));
  const sameStat = sameFile && st.stat.size === size
    && st.stat.mtimeMs === mtimeMs && st.stat.ctimeMs === ctimeMs;
  // Several writes can share one filesystem timestamp, especially on Windows.
  const settled = now - Math.max(mtimeMs, ctimeMs) >= 2000;
  if (sameStat && settled && now - st.checkedAt < ROLLOUT_RECHECK_MS) {
    if (!allowed(st)) return null;
    if (st.fingerprint) return st;
  }

  // Reclassify changed files before reading any transcript data.
  const meta = sessionMeta(file, size);
  const fresh = { file, offset: 0, rest: '', steps: [], working: false, since: 0 };
  if (meta) apply(fresh, meta, Date.parse(meta.timestamp));
  else if (!includeCodex || !includeOpenBot) return null;
  fresh.stat = stat;
  if (!allowed(fresh)) {
    fresh.checkedAt = now;
    files.set(file, fresh);
    return null;
  }
  const fd = fs.openSync(file, 'r');
  try {
    const append = sameFile && st.fingerprint && st.id === fresh.id
      && st.originator === fresh.originator && size >= st.offset
      && rolloutFingerprint(fd, st.offset) === st.fingerprint;
    if (!append) {
      st = fresh;
      st.offset = Math.max(0, size - TAIL);
      st.skipFirst = st.offset > 0;
    }
    const buf = Buffer.alloc(size - st.offset);
    const count = fs.readSync(fd, buf, 0, buf.length, st.offset);
    st.offset += count;
    const lines = (st.rest + buf.subarray(0, count).toString('utf8')).split('\n');
    st.rest = lines.pop();
    if (st.skipFirst && lines.length) { lines.shift(); st.skipFirst = false; }
    for (const line of lines) {
      if (!line.trim()) continue;
      try { const o = JSON.parse(line); apply(st, o, Date.parse(o.timestamp) || Date.now()); } catch {}
    }
    st.fingerprint = rolloutFingerprint(fd, st.offset);
    st.stat = count === buf.length ? stat : null;
    st.checkedAt = now;
    files.set(file, st);
  } finally {
    fs.closeSync(fd);
  }
  return allowed(st) ? st : null;
}

function threadNames() {
  const names = {};
  try {
    for (const line of fs.readFileSync(INDEX, 'utf8').split('\n')) {
      try { const o = JSON.parse(line); if (o.id && o.thread_name) names[o.id] = o.thread_name; } catch {}
    }
  } catch {}
  return names;
}

function recentFiles(now = Date.now(), historyMs = RECENT_HISTORY_MS) {
  const out = new Map();
  const cutoff = now - historyMs;
  const archived = new Set();
  const windows = path.sep === '\\';
  const keyOf = (full) => windows ? full.toLowerCase() : full;
  const record = (full, mtime) => {
    const key = keyOf(full);
    out.set(key, [full, Math.max(mtime, out.get(key)?.[1] ?? 0)]);
  };
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(STATE_DB, { readOnly: true });
    // Windows may keep the creation-day mtime while the app holds the log open.
    const recent = db.prepare(`
      SELECT rollout_path file, updated_at * 1000 mtime, archived
      FROM threads WHERE updated_at >= ?
    `).all(Math.floor(cutoff / 1000));
    for (const { file, mtime, archived: isArchived } of recent) {
      if (typeof file !== 'string') continue;
      let rollout = file;
      if (windows && rollout.startsWith('\\\\?\\')) {
        rollout = rollout.slice(4);
        // Accept extended drive paths only; leave UNC and device paths excluded.
        if (!/^[a-z]:\\/i.test(rollout)) continue;
      }
      const rel = path.relative(SESS, rollout);
      if (rel.startsWith('..') || path.isAbsolute(rel) || !/^rollout-.*\.jsonl$/.test(path.basename(rel))) continue;
      const full = path.resolve(SESS, rel);
      if (isArchived) archived.add(keyOf(full));
      else record(full, mtime);
    }
  } catch {
    // Older Codex installations may only have the rollout logs.
  } finally {
    db?.close();
  }
  for (let d = 0; d < 2; d++) {
    const day = new Date(now - d * 86400000);
    const dir = path.join(SESS, String(day.getFullYear()), String(day.getMonth() + 1).padStart(2, '0'), String(day.getDate()).padStart(2, '0'));
    let list = [];
    try { list = fs.readdirSync(dir).filter((f) => f.startsWith('rollout-') && f.endsWith('.jsonl')); } catch {}
    for (const f of list) {
      const full = path.join(dir, f);
      try {
        const mtime = fs.statSync(full).mtimeMs;
        if (mtime >= cutoff) record(full, mtime);
      } catch {}
    }
  }
  for (const key of archived) out.delete(key);
  return out.values();
}

function progressOf(plan) {
  if (!plan || !plan.length) return null;
  const done = plan.filter((x) => x.status === 'completed').length;
  const cur = plan.find((x) => x.status === 'in_progress');
  return { done, total: plan.length, current: cur ? short(cur.text, 50) : null };
}

function readCodexSessions({ includeCodex = true, includeOpenBot = true, now = Date.now(), historyMs = RECENT_HISTORY_MS } = {}) {
  if (!includeCodex && !includeOpenBot) return [];
  const out = [];
  let names;
  for (const [full, mtime] of recentFiles(now, historyMs)) {
    const st = read(full, includeCodex, includeOpenBot, now);
    if (!st?.id || !selected(st, includeCodex, includeOpenBot)) continue;
    names ??= threadNames();
    const working = st.working && now - (st.lastActivity || mtime) < STALE_MIN * 60000;
    const waitingSince = st.working ? st.inputRequests?.values().next().value : null;
    const isBot = st.originator === 'openbot';
    const thread = (names[st.id] || '').replace(/^OpenBot\s*·\s*/, '');
    const title = isBot ? (agentName(st.cwd) || thread || 'OpenBot') : (thread || st.prompt || path.basename(st.cwd || ''));
    out.push({
      id: 'codex:' + st.id,
      tool: isBot ? 'openbot' : 'codex',
      title: short(title, 40),
      project: path.basename(st.cwd || ''),
      cwd: st.cwd,
      state: waitingSince ? 'waiting' : working ? 'working' : 'idle',
      waitingFor: waitingSince ? 'input needed' : null,
      branch: branchOf(st.cwd, now),
      model: st.model || null,
      since: waitingSince || (st.working && !working ? st.lastActivity : st.since) || st.startedAt || mtime,
      lastActivity: st.completedAt || Math.max(st.lastActivity || 0, st.since || 0, mtime),
      startedAt: st.startedAt,
      activity: working ? (st.cur?.text || 'Thinking') : null,
      prompt: st.prompt || null,
      note: st.note || null,
      steps: working ? st.steps.slice(-3) : [],
      current: working ? (st.cur || { kind: '생각', text: 'Thinking' }) : null,
      progress: progressOf(st.plan),
      tokens: st.tokens ? { ...st.tokens } : null,
    });
  }
  return out.filter((s) => isRecentSession(s, now, historyMs));
}

// Plan limits: Codex writes the account's rate limits into token_count events.
// Some events carry an empty limit set (for example limit_id "premium"); skip those.
const limitCache = new Map(); // file -> { size, raw }
function limitsInFile(file) {
  let size;
  try { size = fs.statSync(file).size; } catch { return null; }
  const hit = limitCache.get(file);
  if (hit && hit.size === size) return hit.raw;
  let raw = null;
  try {
    const len = Math.min(size, 512 * 1024), buf = Buffer.alloc(len);
    const fd = fs.openSync(file, 'r'); fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    const lines = buf.toString('utf8').split('\n');
    for (let i = lines.length - 1; i >= 0 && !raw; i--) {
      if (!lines[i].includes('"rate_limits"')) continue;
      try {
        const o = JSON.parse(lines[i]), rl = o.payload?.rate_limits;
        const windows = [rl?.primary, rl?.secondary].filter(Boolean)
          .map((w) => ({ minutes: w.window_minutes, usedPercent: w.used_percent, resetsAt: w.resets_at * 1000 }));
        if (windows.length) raw = { plan: rl.plan_type || null, windows, checkedAt: Date.parse(o.timestamp) || null };
      } catch {}
    }
  } catch {}
  limitCache.set(file, { size, raw });
  return raw;
}

function readCodexLimits(now = Date.now(), { includeOpenBot = true } = {}) {
  const list = [...recentFiles()].sort((a, b) => b[1] - a[1]);
  let checked = 0;
  for (const [file] of list) {
    if (!includeOpenBot) {
      try {
        const meta = sessionMeta(file, fs.statSync(file).size);
        if (!meta || meta.payload?.originator === 'openbot') continue;
      } catch { continue; }
    }
    if (checked++ >= 10) break;
    const raw = limitsInFile(file);
    if (raw) return normalizeLimits(raw, now);
  }
  return null;
}

module.exports = { readCodexSessions, readCodexLimits, agentName };

if (require.main === module) console.log(JSON.stringify(readCodexSessions(), null, 2));
