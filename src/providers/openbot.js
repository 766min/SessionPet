const path = require('node:path');
const { isRecentSession, RECENT_HISTORY_MS } = require('../core/session-policy');
const { branchOf } = require('./git-branch');

const delegatedTurns = `
  SELECT json_extract(a.assignment_json, '$.turnId') turnId
  FROM projection_channel_assignments a
  JOIN projection_channel_tasks task ON task.task_id = a.task_id
  WHERE json_extract(task.task_json, '$.parentTaskId') IS NOT NULL
    AND json_type(a.assignment_json, '$.turnId') = 'text'
`;
const sessions = (delegated) => `
  WITH delegated_turns AS (${delegated})
  SELECT t.thread_id id, t.title, v.started_at startedAt,
         v.completed_at completedAt, v.status = 'running' AS working,
         v.turn_id turnId, t.agent_id agentId, p.id providerSessionId, p.external_session_id providerSession, p.model,
         v.turn_id IN (SELECT turnId FROM delegated_turns) delegated,
         json_extract(a.agent_json, '$.name') agent,
         json_extract(a.agent_json, '$.hiddenAt') IS NOT NULL hidden,
         EXISTS (SELECT 1 FROM projection_thread_messages m
          WHERE m.thread_id = t.thread_id AND m.turn_id = v.turn_id AND m.author = 'user'
            AND coalesce(json_extract(m.message_json, '$.source'), 'user') <> 'routine') hasUserMessage,
         json_extract(a.agent_json, '$.workspacePath') workspace,
         (SELECT json_extract(m.message_json, '$.text') FROM projection_thread_messages m
          WHERE m.thread_id = t.thread_id AND m.turn_id = v.turn_id AND m.author = 'user'
          ORDER BY m.ordinal DESC LIMIT 1) prompt,
         (SELECT json_extract(m.message_json, '$.plan.steps') FROM projection_thread_messages m
          WHERE m.thread_id = t.thread_id AND m.turn_id = v.turn_id AND m.item_type = 'plan'
          ORDER BY m.ordinal DESC LIMIT 1) plan,
         (SELECT coalesce(json_extract(m.message_json, '$.createdAt'), v.started_at)
          FROM projection_thread_messages m
          WHERE v.status = 'running' AND m.thread_id = t.thread_id AND m.turn_id = v.turn_id
            AND m.item_type = 'question_prompt'
            AND json_type(m.message_json, '$.questionPrompt.requestId') = 'text'
            AND json_extract(m.message_json, '$.questionPrompt.resolution') IS NULL
          ORDER BY m.ordinal LIMIT 1) waitingAt,
         (SELECT max(json_extract(m.message_json, '$.createdAt'))
          FROM projection_thread_messages m WHERE m.thread_id = t.thread_id AND m.turn_id = v.turn_id) lastMessageAt
  FROM projection_threads t
  JOIN projection_agents a ON a.agent_id = t.agent_id
  JOIN projection_turns v ON v.turn_id = coalesce(
    (SELECT active.turn_id FROM projection_turns active
     WHERE active.turn_id = t.active_turn_id AND active.thread_id = t.thread_id AND active.status = 'running'),
    (SELECT recent.turn_id FROM projection_turns recent WHERE recent.thread_id = t.thread_id
       AND recent.turn_id NOT IN (SELECT turnId FROM delegated_turns)
     ORDER BY recent.started_at DESC, recent.turn_id DESC LIMIT 1)
  )
  LEFT JOIN projection_provider_sessions p ON p.id = v.provider_session_id
  WHERE ((v.status = 'running' AND v.turn_id = t.active_turn_id)
         OR julianday(v.completed_at) >= julianday(?))
    AND NOT EXISTS (SELECT 1 FROM projection_agent_threads x WHERE x.thread_id = t.thread_id AND x.archived_at IS NOT NULL)
`;
const usageForTurn = (cost = 'sum(estimated_cost_usd)') => `
  SELECT ${cost} costUsd,
         sum(coalesce(json_extract(tokens_json, '$.uncachedInput'), 0)
           + coalesce(json_extract(tokens_json, '$.cachedInput'), 0)
           + coalesce(json_extract(tokens_json, '$.cacheCreation'), 0)) input,
         sum(coalesce(json_extract(tokens_json, '$.cachedInput'), 0)) cached,
         sum(coalesce(json_extract(tokens_json, '$.output'), 0)) output
  FROM agent_usage_records WHERE agent_id = ? AND turn_id = ? AND session_id = ?
`;
// A channel request runs one turn per member agent; they share the channel.
const channelForTurn = `
  SELECT c.channel_id channelId, json_extract(c.channel_json, '$.name') name
  FROM projection_channel_assignments a JOIN projection_channels c ON c.channel_id = a.channel_id
  WHERE json_extract(a.assignment_json, '$.turnId') = ? LIMIT 1
`;
// A turn cut off before its assignment was saved still belongs to its thread's channel.
const channelForThread = `
  SELECT c.channel_id channelId, json_extract(c.channel_json, '$.name') name
  FROM projection_channel_assignments a
  JOIN projection_turns v ON v.turn_id = json_extract(a.assignment_json, '$.turnId')
  JOIN projection_channels c ON c.channel_id = a.channel_id
  WHERE v.thread_id = ? ORDER BY v.started_at DESC LIMIT 1
`;

// One chick per channel: members working on it are listed, tokens summed.
function mergeChannel(list, name) {
  if (list.length === 1) return { ...list[0], title: short([name, list[0].agent].filter(Boolean).join(' · '), 60) };
  const first = [...list].sort((a, b) =>
    Number(b.state === 'waiting') - Number(a.state === 'waiting') || a.since - b.since
  )[0];
  const sum = (k) => list.reduce((n, s) => n + (s.tokens?.[k] || 0), 0);
  const withTokens = list.filter((s) => s.tokens);
  return {
    ...first,
    title: short(`${name || 'OpenBot'} · ${list.map((s) => s.agent).filter(Boolean).join(', ')}`, 60),
    progress: list.find((s) => s.progress)?.progress || null,
    steps: list.flatMap((s) => s.steps).slice(-8),
    tokens: withTokens.length ? { input: sum('input'), cached: sum('cached'), output: sum('output'),
      // Mixed models cannot be added as tokens fairly, but money can; null when no member has a price.
      costUsd: withTokens.some((s) => s.tokens.costUsd != null) ? sum('costUsd') : null, model: withTokens[0].tokens.model } : null,
  };
}

function short(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

function readProgress(plan) {
  if (!plan) return null;
  let steps;
  try { steps = JSON.parse(plan); } catch { return null; }
  if (!Array.isArray(steps) || !steps.length) return null;
  const current = steps.find((step) => step.status === 'in_progress');
  return { done: steps.filter((step) => step.status === 'completed').length, total: steps.length,
    current: current ? short(current.step || current.text, 50) : null };
}

const openBotDatabasePath = (appData) => path.join(appData, 'OpenBot', 'openbot.db');

function readOpenBotSessions(providerSessions = [], file,
  { now = Date.now(), historyMs = RECENT_HISTORY_MS } = {}) {
  if (!file) return [];
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(file, { readOnly: true });
    let usage;
    // Older OpenBot databases may lack usage records or their cost column.
    try { usage = db.prepare(usageForTurn()); } catch { try { usage = db.prepare(usageForTurn('NULL')); } catch {} }
    let channelOf;
    let threadChannel;
    try { channelOf = db.prepare(channelForTurn); threadChannel = db.prepare(channelForThread); } catch {} // Older databases have no channels.
    let sessionRows;
    try { sessionRows = db.prepare(sessions(delegatedTurns)); }
    catch { sessionRows = db.prepare(sessions('SELECT NULL AS turnId WHERE 0')); }
    const providers = new Map(providerSessions.map((s) => [s.id.replace(/^codex:/, ''), s]));
    const rows = sessionRows.all(new Date(now - historyMs).toISOString()).flatMap((row) => {
      const channel = channelOf?.get(row.turnId) || threadChannel?.get(row.id) || null;
      if (row.delegated && !channel) return [];
      if (row.hidden && !channel && !row.hasUserMessage) return [];
      const provider = providers.get(row.providerSession);
      const cwd = provider?.cwd || row.workspace || '';
      const state = row.waitingAt ? 'waiting' : row.working ? 'working' : 'idle';
      const current = state === 'working' ? (provider?.current || { kind: '생각', text: 'Working' }) : null;
      const title = row.title && row.title !== row.agent ? [row.agent, row.title].filter(Boolean).join(' · ') : row.agent;
      const tokens = usage?.get(row.agentId, row.turnId, row.providerSessionId);
      const since = Date.parse(row.waitingAt || (row.working ? row.startedAt : row.completedAt)) || now;
      return [{
        id: `openbot:${row.id}`, tool: 'openbot', title: short(title || 'OpenBot', 60), cwd,
        project: path.basename(cwd), state, waitingFor: state === 'waiting' ? 'input needed' : null,
        branch: provider?.branch || branchOf(cwd, now), model: row.model || provider?.model || null,
        since, lastActivity: Math.max(since, Date.parse(row.lastMessageAt) || 0, provider?.lastActivity || 0),
        startedAt: Date.parse(row.startedAt) || null, current, activity: current?.text || null,
        prompt: short(row.prompt, 320) || provider?.prompt || null,
        note: provider?.note || null, steps: provider?.steps || [],
        progress: readProgress(row.plan) || provider?.progress || null,
        tokens: tokens?.input != null ? { ...tokens, costUsd: tokens.costUsd ?? null, model: row.model } : null,
        agent: row.agent, channel, delegated: row.delegated,
      }];
    }).filter((s) => isRecentSession(s, now, historyMs));
    const out = [];
    const channels = new Map();
    for (const s of rows) {
      if (!s.channel) { out.push(s); continue; }
      if (!channels.has(s.channel.channelId)) channels.set(s.channel.channelId, []);
      channels.get(s.channel.channelId).push(s);
    }
    for (const [channelId, list] of channels) {
      const direct = list.filter((s) => !s.delegated && s.state !== 'idle');
      const active = direct.length ? direct : list.filter((s) => s.state !== 'idle');
      const shown = active.length ? active : [[...list].sort((a, b) => b.since - a.since)[0]];
      out.push({
        ...mergeChannel(shown, list[0].channel.name),
        id: `openbot:channel:${channelId}`,
        lastActivity: Math.max(...list.map((s) => s.lastActivity)),
      });
    }
    return out.map(({ agent, channel, delegated, ...s }) => s);
  } catch {
    return []; // OpenBot may be absent or updating its local schema.
  } finally {
    db?.close();
  }
}

module.exports = { openBotDatabasePath, readOpenBotSessions };
