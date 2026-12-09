// Plan usage limits (for example a 5-hour and a weekly window) in one shape for every LLM tool.
// Only windows the tool really reports are kept: a plan without a 5-hour window shows the weekly
// one alone, and a plan or account with no windows at all (API keys, some free plans) gets null.
const WINDOW_IDS = { 300: '5h', 10080: 'week' };

function normalizeLimits(raw, now = Date.now()) {
  if (!raw || !Array.isArray(raw.windows)) return null;
  const windows = raw.windows.flatMap((w) => {
    const minutes = Number(w?.minutes), used = w?.usedPercent, resetsAt = Number(w?.resetsAt) || null;
    if (!(minutes > 0) || typeof used !== 'number' || !Number.isFinite(used)) return [];
    // A window whose reset time has passed no longer says anything about current use.
    if (resetsAt && resetsAt <= now) return [];
    return [{ id: WINDOW_IDS[minutes] || `${minutes}m`, minutes,
      usedPercent: Math.min(100, Math.max(0, Math.round(used * 10) / 10)), resetsAt }];
  }).sort((a, b) => a.minutes - b.minutes);
  if (!windows.length) return null;
  return { plan: typeof raw.plan === 'string' && raw.plan ? raw.plan : null, windows, checkedAt: Number(raw.checkedAt) || null };
}

module.exports = { normalizeLimits, WINDOW_IDS };
