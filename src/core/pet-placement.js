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

const ARRANGE_SHAPES = Object.freeze(['row', 'rows', 'tower']);
const MAX_ROWS = 3;

// The spots of one arrange shape, best spot first. Every spot lies inside the work area and none overlap.
// row: one line going left from the basket. rows: that line, then the line above it when full (3 lines at most).
// tower: a column above the basket; a column never rises above half the work area, the next one starts to its left.
function shapeSlots(area, scale, shape) {
  const basket = basketPosition(area, scale);
  const { height, gap, step } = petSize(scale);
  const vstep = height + gap;
  const columns = Math.max(0, Math.floor((basket.x - area.x) / step));
  const left = (column) => basket.x - (column + 1) * step;
  const slots = [];
  if (shape === 'rows') {
    const lines = Math.min(MAX_ROWS, Math.floor((basket.y - area.y) / vstep) + 1);
    for (let line = 0; line < lines; line += 1) {
      for (let column = 0; column < columns; column += 1) slots.push({ x: left(column), y: basket.y - line * vstep });
    }
  } else if (shape === 'tower') {
    const room = Math.floor((basket.y - area.y) / vstep);
    // never fewer than 2 levels (when the screen has room), so a tower is still a tower on a short screen at a big pet size
    const tall = Math.max(1, Math.min(Math.max(2, Math.floor((area.height / 2 + gap) / vstep)), room + 1));
    // the basket is the bottom of the first tower, so that tower holds one pet fewer
    for (let level = 1; level < tall; level += 1) slots.push({ x: basket.x, y: basket.y - level * vstep });
    for (let column = 0; column < columns; column += 1) {
      for (let level = 0; level < tall; level += 1) slots.push({ x: left(column), y: basket.y - level * vstep });
    }
  } else {
    for (let column = 0; column < columns; column += 1) slots.push({ x: left(column), y: basket.y });
  }
  return slots;
}

function arrangePets(visible, resting, area, basketId, heldId, scale = DEFAULT_PET_SCALE, shape = 'row') {
  const basket = basketPosition(area, scale);
  const slots = shapeSlots(area, scale, ARRANGE_SHAPES.includes(shape) ? shape : 'row');
  const capacity = slots.length;
  const ordered = [...visible].sort((a, b) => ((priority[a.state] ?? 2) - (priority[b.state] ?? 2)
    || (b.lastActivity ?? b.since) - (a.lastActivity ?? a.since) || a.id.localeCompare(b.id)));
  const held = ordered.findIndex(({ id }) => id === heldId);
  // Leave the dragged window alive when a newer session would push it out.
  if (capacity && held >= capacity) { const [dragged] = ordered.splice(held, 1); ordered.splice(capacity - 1, 0, dragged); }
  const row = ordered.slice(0, capacity);
  const targets = Object.fromEntries(row.map(({ id }, index) => [id, slots[index]]));
  targets[basketId] = basket;
  return { visible: row, resting: [...resting, ...ordered.slice(capacity)], targets };
}

module.exports = { ARRANGE_SHAPES, shapeSlots, PET_WIDTH, PET_HEIGHT, ROW_STEP, DEFAULT_PET_SCALE, petSize, rescaleAtFeet, basketPosition, clampToWorkArea, overlaps, arrangePets };
