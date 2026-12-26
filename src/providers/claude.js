// Reads live Claude Code sessions from the local machine.
// Source 1: ~/.claude/sessions/<pid>.json  -> one file per running Claude Code process,
//           with status "busy" / "idle", title, folder and start time.
// Source 2: ~/.claude/projects/<folder>/<sessionId>.jsonl -> the conversation log,
//           read incrementally for the current step and the to-do list (progress).
//
// Output (also the contract a backend service can serve instead):
// [{ id, tool, title, project, cwd, state: 'working'|'waiting'|'idle', waitingFor, branch, model, since, startedAt,
//    activity, prompt, progress: { done, total, current } | null }]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { StringDecoder } = require('node:string_decoder');
const { isRecentSession, RECENT_HISTORY_MS, REST_AFTER_MS } = require('../core/session-policy');
const { branchOf } = require('./git-branch');

const HOME = path.join(os.homedir(), '.claude');
const SESS_DIR = path.join(HOME, 'sessions');
const PROJ_DIR = path.join(HOME, 'projects');
const TAIL_LIMIT = 512 * 1024; // first read of a big log: only the last 512 KB
const SOURCE_SCAN_LIMIT = 16 * 1024;

const logs = new Map(); // sessionId -> transcript cache

function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function findLog(sessionId, cwd) {
  const guess = path.join(PROJ_DIR, cwd.replace(/[^A-Za-z0-9]/g, '-'), sessionId + '.jsonl');
  if (fs.existsSync(guess)) return guess;
  try {
    for (const d of fs.readdirSync(PROJ_DIR)) {
      const f = path.join(PROJ_DIR, d, sessionId + '.jsonl');
      if (fs.existsSync(f)) return f;
    }
  } catch {}
  return null;
}

const short = (s, n = 60) => {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
};

// Each step gets a kind so the bubble can show what sort of work it is:
// 생각 / 읽기 / 수정 / 명령 / 검색 / 웹 / 서버 / MCP / 메모리 / 도우미 / 할 일 / 스킬 / 답변
const MEMORY_RE = /memor|remember|forget|recall/i;
function describeTool(name, input = {}) {
  const file = (p) => (p ? path.basename(String(p)) : '');
  const isMemFile = (p) => /(?:^|[\\/])MEMORY\.md$|[\\/]\.claude[\\/]projects[\\/][^\\/]+[\\/]memory[\\/]/i.test(String(p || ''));
  switch (name) {
    case 'Edit': case 'MultiEdit': case 'Write': case 'NotebookEdit': {
      const f = input.file_path || input.notebook_path;
      return { kind: isMemFile(f) ? '메모리' : '수정', text: `Editing ${file(f)}` };
    }
    case 'Read': return { kind: isMemFile(input.file_path) ? '메모리' : '읽기', text: `Reading ${file(input.file_path)}` };
    case 'Bash': case 'PowerShell': {
      const cmd = String(input.command || '');
      const client = /^\s*(ssh|scp|curl(?:\.exe)?|wget(?:\.exe)?|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|gh\s+api|kubectl)\b/i.exec(cmd);
      if (client) {
        const url = cmd.match(/https?:\/\/[^\s"'<>|;]+/i)?.[0];
        const host = URL.parse(url || '')?.host;
        return { kind: '서버', text: host ? `Opening ${short(host, 44)}` : `Running ${client[1]}` };
      }
      return { kind: '명령', text: input.description ? short(input.description, 44) : short(cmd, 44) };
    }
    case 'Grep': case 'Glob': return { kind: '검색', text: `Searching code: ${short(input.pattern, 30)}` };
    case 'WebFetch': {
      let host = ''; try { host = new URL(input.url).host; } catch {}
      return { kind: '웹', text: host ? `Opening ${host}` : 'Reading a web page' };
    }
    case 'WebSearch': return { kind: '웹', text: `Searching the web: ${short(input.query, 30)}` };
    case 'Agent': case 'Task': return { kind: '도우미', text: short(input.description || 'Delegating a subtask', 40) };
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate': case 'TaskList': return { kind: '할 일', text: 'Updating the to-do list' };
    case 'Skill': return { kind: '스킬', text: `Using ${short(input.skill || input.name, 30)} skill` };
    default: {
      const m = name.match(/^mcp__(.+?)__(.+)$/);
      if (m) {
        const tool = m[2].replace(/_/g, ' ');
        return { kind: MEMORY_RE.test(m[2]) ? '메모리' : 'MCP', text: `${m[1].replace(/_/g, ' ')} · ${tool}` };
      }
      return { kind: MEMORY_RE.test(name) ? '메모리' : '도구', text: `Using ${name}` };
    }
  }
}

// a new request clears the step history of the previous one
function setPrompt(st, text) {
  const p = short(text, 320);
  if (!p || p === st.prompt) return;
  st.prompt = p; st.steps = []; st.note = null; st.cur = { kind: '생각', text: 'Reading the request' };
  st.pendingTools.clear();
}
function addStep(st, step) {
  st.cur = step;
  st.steps = st.steps || [];
  const last = st.steps[st.steps.length - 1];
  if (!last || last.text !== step.text || last.kind !== step.kind) st.steps.push(step);
  if (st.steps.length > 4) st.steps.shift();
}
function apply(st, o) {
  if (o.isSidechain) return;
  if (o.type === 'user' || o.type === 'assistant') {
    st.cwd ||= o.cwd;
    st.entrypoint ||= o.entrypoint;
    st.lastActivity = Math.max(st.lastActivity || 0, Date.parse(o.timestamp) || 0);
    if (o.gitBranch && o.gitBranch !== 'HEAD') st.branch = o.gitBranch;
    if (o.type === 'assistant' && o.message?.model && o.message.model !== '<synthetic>') st.model = o.message.model;
  }
  const message = o.message;
  if (o.type === 'user' && !o.isMeta && !o.isCompactSummary) {
    const content = typeof message?.content === 'string' ? [{ type: 'text', text: message.content }] : message?.content;
    if (Array.isArray(content) && !content.some((c) => c.type === 'tool_result') &&
        content.some((c) => c.type === 'text' && c.text?.trim() && !/^\s*</.test(c.text))) {
      st.tokenMessages = new Map();
    }
  }
  if (st.tokenMessages && o.type === 'assistant' && message?.id && message.usage && message.model !== '<synthetic>') {
    const { input_tokens: fresh, cache_creation_input_tokens: written = 0, cache_read_input_tokens: cached = 0,
      output_tokens: output } = message.usage;
    if ([fresh, written, cached, output].every(Number.isSafeInteger)) {
      // Claude can log several content blocks for a single assistant message.
      st.tokenMessages.set(message.id, { input: fresh + written + cached, cached, output });
    }
  }
  if (o.type === 'custom-title' && o.customTitle) st.title = o.customTitle;
  else if (o.type === 'summary' && o.summary && !st.title) st.title = o.summary;
  else if (o.type === 'last-prompt' && o.lastPrompt) setPrompt(st, o.lastPrompt);
  if (!o.message || !Array.isArray(o.message.content)) {
    if (o.type === 'user' && typeof o.message?.content === 'string' && !o.isMeta) setPrompt(st, o.message.content);
    return;
  }
  for (const c of o.message.content) {
    if (o.type === 'assistant' && c.type === 'tool_use') {
      const step = describeTool(c.name, c.input);
      if (c.id) st.pendingTools.set(c.id, step);
      addStep(st, step);
      if (c.name === 'TodoWrite' && Array.isArray(c.input?.todos)) {
        st.todos = c.input.todos.map((t) => ({ text: t.activeForm || t.content, status: t.status }));
      } else if (c.name === 'TaskCreate') {
        st.pendingCreates.set(c.id, { text: c.input?.activeForm || c.input?.subject, status: 'pending' });
      } else if (c.name === 'TaskUpdate' && c.input?.taskId) {
        const t = st.tasks.get(String(c.input.taskId));
        if (t && c.input.status) t.status = c.input.status;
        if (t && c.input.status === 'deleted') st.tasks.delete(String(c.input.taskId));
      }
    } else if (o.type === 'assistant' && c.type === 'text' && c.text?.trim()) {
      st.note = short(c.text, 240); // Claude's own words about what it is doing
      st.cur = { kind: '답변', text: 'Writing a reply' };
    } else if (o.type === 'assistant' && (c.type === 'thinking' || c.type === 'redacted_thinking')) {
      st.cur = { kind: '생각', text: 'Thinking' };
    } else if (o.type === 'user' && c.type === 'tool_result') {
      st.pendingTools.delete(c.tool_use_id);
      st.cur = { kind: '생각', text: 'Reviewing results' };
      if (!st.pendingCreates.has(c.tool_use_id)) continue;
      const text = typeof c.content === 'string' ? c.content : JSON.stringify(c.content);
      const id = (text.match(/#?(\d+)/) || [])[1] || String(st.tasks.size + 1);
      st.tasks.set(id, st.pendingCreates.get(c.tool_use_id));
      st.pendingCreates.delete(c.tool_use_id);
    } else if (o.type === 'user' && c.type === 'text' && !o.isMeta && !/^<(command|local-command|system)/.test(c.text)) {
      setPrompt(st, c.text);
    }
  }
}

function transcriptEntrypoint(file, size) {
  const limit = Math.min(size, SOURCE_SCAN_LIMIT);
  if (!limit) return null;
  const fd = fs.openSync(file, 'r');
  const decoder = new StringDecoder('utf8');
  const chunk = Buffer.alloc(1024);
  let rest = '';
  try {
    for (let offset = 0; offset < limit;) {
      const count = fs.readSync(fd, chunk, 0, Math.min(chunk.length, limit - offset), offset);
      if (!count) break;
      offset += count;
      const lines = (rest + decoder.write(chunk.subarray(0, count))).split('\n');
      rest = lines.pop();
      for (const line of lines) {
        if (!line.includes('"entrypoint"')) continue;
        try {
          const event = JSON.parse(line);
          if (!event.isSidechain && (event.type === 'user' || event.type === 'assistant')
            && typeof event.entrypoint === 'string' && event.entrypoint) return event.entrypoint;
        } catch {}
      }
    }
  } finally { fs.closeSync(fd); }
  return null;
}

function readLog(sessionId, cwd, candidateFile, { skipManaged = false, entrypoint } = {}) {
  let st = logs.get(sessionId);
  if (!st) {
    const file = candidateFile || findLog(sessionId, cwd);
    if (!file) return null;
    st = { file, offset: 0, rest: '', todos: null, tasks: new Map(), pendingCreates: new Map(), pendingTools: new Map() };
    try { st.offset = Math.max(0, fs.statSync(file).size - TAIL_LIMIT); } catch {}
    st.skipFirst = st.offset > 0;
    logs.set(sessionId, st);
  }
  let stat;
  try { stat = fs.statSync(st.file); } catch { return skipManaged ? null : st; }
  const { size, mtimeMs } = stat;
  if (skipManaged) {
    if (st.entrypoint === 'openbot') return null;
    if (typeof entrypoint !== 'string' || !entrypoint) {
      if (st.source?.size !== size || st.source?.mtimeMs !== mtimeMs) {
        try { st.source = { size, mtimeMs, entrypoint: transcriptEntrypoint(st.file, size) }; }
        catch { return null; }
      }
      entrypoint = st.source.entrypoint;
    }
    // Missing provenance must not allow an unlisted OpenBot transcript to be read.
    if (!entrypoint || entrypoint === 'openbot' || st.source?.entrypoint === 'openbot') return null;
  }
  if (size < st.offset) { st.offset = 0; st.rest = ''; st.tokenMessages = null; }
  if (size > st.offset) {
    const fd = fs.openSync(st.file, 'r');
    const buf = Buffer.alloc(size - st.offset);
    fs.readSync(fd, buf, 0, buf.length, st.offset);
    fs.closeSync(fd);
    const lines = (st.rest + buf.toString('utf8')).split('\n');
    st.rest = lines.pop();
    if (st.skipFirst) lines.shift();
    st.offset = size;
    st.skipFirst = false;
    for (const line of lines) {
      if (!line.trim()) continue;
      try { apply(st, JSON.parse(line)); } catch {}
    }
  }
  return st;
}

function progressOf(st) {
  const list = st.tasks.size ? [...st.tasks.values()] : st.todos;
  if (!list || !list.length) return null;
  const done = list.filter((t) => t.status === 'completed').length;
  const cur = list.find((t) => t.status === 'in_progress');
  return { done, total: list.length, current: cur ? short(cur.text, 50) : null };
}

function tokensOf(messages) {
  // shortcut: if the last request starts before the initial log tail, wait for the next request.
  if (!messages?.size) return null;
  const total = { input: 0, cached: 0, output: 0 };
  for (const usage of messages.values()) {
    total.input += usage.input;
    total.cached += usage.cached;
    total.output += usage.output;
  }
  return total;
}

let historyScanAt = 0, history = [];
let liveHistoryIds = new Set();

function recentTranscripts(now, refresh) {
  if (!refresh && now - historyScanAt < 30_000) return history;
  historyScanAt = now;
  history = [];
  let projects;
  try { projects = fs.readdirSync(PROJ_DIR, { withFileTypes: true }); } catch { return history; }
  for (const project of projects) {
    if (!project.isDirectory()) continue;
    const dir = path.join(PROJ_DIR, project.name);
    let files;
    try { files = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const file of files) {
      if (!file.isFile() || !/^[\w-]+\.jsonl$/.test(file.name)) continue;
      const full = path.join(dir, file.name);
      try {
        const { mtimeMs } = fs.statSync(full);
        if (now - mtimeMs < RECENT_HISTORY_MS) history.push({ id: path.basename(file.name, '.jsonl'), full, mtimeMs });
      } catch {}
    }
  }
  return history;
}

function desktopRoots() {
  const { LOCALAPPDATA, APPDATA } = process.env;
  return [
    LOCALAPPDATA && path.join(LOCALAPPDATA, 'Claude-Data', 'claude_pzs8sxrjxfjjc', 'claude-code-sessions'),
    APPDATA && path.join(APPDATA, 'Claude', 'claude-code-sessions'),
  ].filter((root) => root && path.isAbsolute(root));
}

function desktopEntries(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

function rewindChain({ cliSessionId: current, rewindEdges } = {}) {
  if (typeof current !== 'string' || !current || !Array.isArray(rewindEdges)) return null;
  const parents = new Map();
  for (const edge of rewindEdges) {
    const { parent, child } = edge || {};
    if (typeof parent !== 'string' || !parent || typeof child !== 'string' || !child) return null;
    if (parents.has(child) && parents.get(child) !== parent) return null;
    parents.set(child, parent);
  }
  const previous = new Set();
  for (let id = parents.get(current); id; id = parents.get(id)) {
    if (id === current || previous.has(id)) return null;
    previous.add(id);
  }
  return previous.size ? { current, previous } : null;
}

let desktopMetadata = new Map();

function hiddenRewindIds(roots, displayed) {
  const previousMetadata = desktopMetadata;
  desktopMetadata = new Map();
  const hidden = new Set();
  for (const root of roots) {
    // Desktop organizes metadata under an organization and an account directory.
    const organizations = desktopEntries(root).filter((entry) => entry.isDirectory());
    for (const organization of organizations) {
      const orgDir = path.join(root, organization.name);
      for (const account of desktopEntries(orgDir).filter((entry) => entry.isDirectory())) {
        const accountDir = path.join(orgDir, account.name);
        for (const entry of desktopEntries(accountDir)) {
          if (!entry.isFile() || !/^local_[\w-]+\.json$/.test(entry.name)) continue;
          const file = path.join(accountDir, entry.name);
          try {
            const { mtimeMs, size } = fs.statSync(file);
            const cached = previousMetadata.get(file);
            const record = cached?.mtimeMs === mtimeMs && cached.size === size
              ? cached
              : { mtimeMs, size, chain: rewindChain(JSON.parse(fs.readFileSync(file, 'utf8')) || {}) };
            desktopMetadata.set(file, record);
            if (!record.chain) continue;
            const { current, previous } = record.chain;
            if (!displayed.has(current)) continue;
            // Desktop may advertise the new process before it writes any conversation activity.
            if (!displayed.get(current)) {
              if ([...previous].some((id) => displayed.get(id))) hidden.add(current);
              continue;
            }
            for (const id of previous) hidden.add(id);
          } catch { /* Metadata may be absent or rewritten between polling and reading. */ }
        }
      }
    }
  }
  return hidden;
}

function readSessions({ includeClaude = true, includeOpenBot = false, includeHistory = false, now = Date.now(), historyMs = RECENT_HISTORY_MS } = {}) {
  if (!includeClaude && !includeOpenBot) return [];
  let files = [];
  try { files = fs.readdirSync(SESS_DIR).filter((f) => /^\d+\.json$/.test(f)); } catch {}
  const out = [], seen = new Set(), managed = new Set();
  const desktopActivity = new Map();
  for (const f of files) {
    let s;
    try { s = JSON.parse(fs.readFileSync(path.join(SESS_DIR, f), 'utf8')); } catch { continue; }
    if (s?.entrypoint === 'openbot') managed.add(s.sessionId);
    if (!s?.sessionId || !Number.isInteger(s.pid) || s.pid <= 0 || !alive(s.pid) || seen.has(s.sessionId)) continue;
    seen.add(s.sessionId);
    const isBot = s.entrypoint === 'openbot';
    if (isBot ? !includeOpenBot : !includeClaude) continue;
    const skipManaged = !includeOpenBot;
    const st = readLog(s.sessionId, s.cwd || '', undefined, { skipManaged, entrypoint: s.entrypoint }) || {};
    const cachedLog = logs.get(s.sessionId);
    if (skipManaged && (cachedLog?.source?.entrypoint === 'openbot' || cachedLog?.entrypoint === 'openbot')) continue;
    if (s.entrypoint === 'claude-desktop') desktopActivity.set(s.sessionId, Boolean(st.lastActivity));
    const name = s.nameSource === 'user' ? s.name : null;
    const startedAt = Number(s.startedAt) || Date.parse(s.startedAt);
    // Desktop can briefly mark a restarted old chat busy before it has any new conversation activity.
    const restartingOldChat = s.entrypoint === 'claude-desktop' && st.lastActivity
      && startedAt - st.lastActivity >= REST_AFTER_MS;
    const working = s.status === 'busy' && !restartingOldChat;
    // "waiting" = Claude stopped to ask the user something (permission, question, plan approval).
    const waiting = s.status === 'waiting';
    const stamp = s.statusUpdatedAt || s.updatedAt || s.startedAt;
    const stampMs = (typeof stamp === 'string' ? Number(stamp) || Date.parse(stamp) : stamp) || 0;
    // Claude Desktop restarts the CLI process for old chats (on app start or when the chat is opened),
    // which resets statusUpdatedAt to "now". An idle session's age is its last real message, not that restart.
    const since = ((!working && !waiting && st.lastActivity) || stampMs) || st.lastActivity || Date.now();
    const current = working ? ([...(st.pendingTools?.values() || [])].at(-1) || st.cur || { kind: '생각', text: 'Thinking' }) : null;
    out.push({
      id: s.sessionId,
      tool: isBot ? 'openbot' : 'claude-code',
      title: short(name || st.title || s.name || st.prompt || path.basename(s.cwd || ''), 40),
      project: path.basename(s.cwd || ''),
      cwd: s.cwd,
      state: working ? 'working' : waiting ? 'waiting' : 'idle',
      waitingFor: waiting ? (s.waitingFor || null) : null,
      since,
      branch: st.branch || branchOf(s.cwd),
      model: st.model || null,
      lastActivity: Math.max(since, st.lastActivity || 0),
      startedAt: s.startedAt,
      activity: current?.text || null,
      prompt: st.prompt || null,
      note: st.note || null,
      steps: working ? (st.steps || []).slice(-3) : [],
      current,
      progress: st.tasks || st.todos ? progressOf(st) : null,
      tokens: tokensOf(st.tokenMessages),
    });
  }
  if (includeClaude && includeHistory) {
    const currentLiveIds = new Set(out.filter((session) => session.tool === 'claude-code').map(({ id }) => id));
    // An exited process can leave a transcript newer than the last history scan.
    const liveSessionEnded = [...liveHistoryIds].some((id) => !currentLiveIds.has(id));
    liveHistoryIds = currentLiveIds;
    for (const { id, full, mtimeMs } of recentTranscripts(now, liveSessionEnded)) {
      if (now - mtimeMs >= historyMs || seen.has(id) || managed.has(id)) continue;
      let st;
      try { st = readLog(id, '', full, { skipManaged: !includeOpenBot }); } catch { continue; }
      if (!st?.cwd || st.entrypoint === 'openbot') continue;
      if (st.entrypoint === 'claude-desktop') desktopActivity.set(id, Boolean(st.lastActivity));
      const since = st.lastActivity || mtimeMs;
      out.push({ id, tool: 'claude-code', title: short(st.title || st.prompt || path.basename(st.cwd), 40),
        project: path.basename(st.cwd), cwd: st.cwd, state: 'idle', since, lastActivity: since,
        branch: st.branch || branchOf(st.cwd), model: st.model || null,
        prompt: st.prompt || null, note: st.note || null, steps: [], progress: progressOf(st), tokens: tokensOf(st.tokenMessages) });
      seen.add(id);
    }
  }
  const recent = out.filter((s) => isRecentSession(s, now, historyMs));
  const displayed = new Map(recent.filter(({ id }) => desktopActivity.has(id)).map(({ id }) => [id, desktopActivity.get(id)]));
  const hidden = displayed.size > 1 ? hiddenRewindIds(desktopRoots(), displayed) : new Set();
  // waiting for the user first, then working, then most recently changed
  const rank = { waiting: 0, working: 1, idle: 2 };
  return recent.filter(({ id }) => !(desktopActivity.has(id) && hidden.has(id)))
    .sort((a, b) => (a.state === b.state ? b.since - a.since : rank[a.state] - rank[b.state]));
}

module.exports = { readSessions };

if (require.main === module) console.log(JSON.stringify(readSessions({ includeOpenBot: process.argv.includes('--all') }), null, 2));
