const PET_WIDTH = 56;
const PET_HEIGHT = 68;
const PET_GAP = 8;
const ROW_STEP = PET_WIDTH + PET_GAP;

function clampToWorkArea(pos, area) {
  return {
    x: Math.min(Math.max(pos.x, area.x), area.x + Math.max(0, area.width - PET_WIDTH)),
    y: Math.min(Math.max(pos.y, area.y), area.y + Math.max(0, area.height - PET_HEIGHT)),
  };
}

function basketPosition(area) {
  return clampToWorkArea({
    x: area.x + area.width - PET_WIDTH - PET_GAP,
    y: area.y + area.height - PET_HEIGHT - PET_GAP,
  }, area);
}

const priority = { waiting: 0, working: 1 };
const overlaps = (a, b) => Math.abs(a.x - b.x) < PET_WIDTH && Math.abs(a.y - b.y) < PET_HEIGHT;

function arrangePets(visible, resting, area, basketId) {
  const basket = basketPosition(area);
  const capacity = Math.floor((basket.x - area.x) / ROW_STEP);
  const ordered = [...visible].sort((a, b) => (
    (priority[a.state] ?? 2) - (priority[b.state] ?? 2)
    || (b.lastActivity ?? b.since) - (a.lastActivity ?? a.since)
    || a.id.localeCompare(b.id)
  ));
  const row = ordered.slice(0, capacity);
  const targets = Object.fromEntries(row.map(({ id }, index) => [
    id, { x: basket.x - (index + 1) * ROW_STEP, y: basket.y },
  ]));
  targets[basketId] = basket;
  return { visible: row, resting: [...resting, ...ordered.slice(capacity)], targets };
}

module.exports = { PET_WIDTH, PET_HEIGHT, ROW_STEP, basketPosition, clampToWorkArea, overlaps, arrangePets };
