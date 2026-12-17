const PET_WIDTH = 56;
const PET_HEIGHT = 68;
const PET_GAP = 8;
const ROW_STEP = PET_WIDTH + PET_GAP;
const DEFAULT_PET_SCALE = 100;

// Window, gap and row step at a size in percent; 100 gives the constants above.
function petSize(scale = DEFAULT_PET_SCALE) {
  const width = Math.round(PET_WIDTH * scale / 100);
  const height = Math.round(PET_HEIGHT * scale / 100);
  const gap = Math.round(PET_GAP * scale / 100);
  return { width, height, gap, step: width + gap };
}

function clampToWorkArea(pos, area, scale = DEFAULT_PET_SCALE) {
  const { width, height } = petSize(scale);
  return {
    x: Math.min(Math.max(pos.x, area.x), area.x + Math.max(0, area.width - width)),
    y: Math.min(Math.max(pos.y, area.y), area.y + Math.max(0, area.height - height)),
  };
}

function basketPosition(area, scale = DEFAULT_PET_SCALE) {
  const { width, height, gap } = petSize(scale);
  return clampToWorkArea({
    x: area.x + area.width - width - gap,
    y: area.y + area.height - height - gap,
  }, area, scale);
}

// Keep the bottom-center point (the feet) fixed when the size changes; the caller clamps to the screen.
function rescaleAtFeet(pos, fromScale, toScale) {
  const from = petSize(fromScale), to = petSize(toScale);
  return {
    x: Math.round(pos.x + from.width / 2 - to.width / 2),
    y: pos.y + from.height - to.height,
  };
}

const priority = { waiting: 0, working: 1 };
const overlaps = (a, b, scale = DEFAULT_PET_SCALE) => {
  const { width, height } = petSize(scale);
  return Math.abs(a.x - b.x) < width && Math.abs(a.y - b.y) < height;
};

function arrangePets(visible, resting, area, basketId, heldId, scale = DEFAULT_PET_SCALE) {
  const basket = basketPosition(area, scale);
  const { step } = petSize(scale);
  const capacity = Math.floor((basket.x - area.x) / step);
  const ordered = [...visible].sort((a, b) => (
    (priority[a.state] ?? 2) - (priority[b.state] ?? 2)
    || (b.lastActivity ?? b.since) - (a.lastActivity ?? a.since)
    || a.id.localeCompare(b.id)
  ));
  const held = ordered.findIndex(({ id }) => id === heldId);
  // Leave the dragged window alive when a newer session would push it out.
  if (capacity && held >= capacity) {
    const [dragged] = ordered.splice(held, 1);
    ordered.splice(capacity - 1, 0, dragged);
  }
  const row = ordered.slice(0, capacity);
  const targets = Object.fromEntries(row.map(({ id }, index) => [
    id, { x: basket.x - (index + 1) * step, y: basket.y },
  ]));
  targets[basketId] = basket;
  return { visible: row, resting: [...resting, ...ordered.slice(capacity)], targets };
}

module.exports = { PET_WIDTH, PET_HEIGHT, ROW_STEP, DEFAULT_PET_SCALE, petSize, rescaleAtFeet, basketPosition, clampToWorkArea, overlaps, arrangePets };
