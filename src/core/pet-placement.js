const PET_WIDTH = 56;
const PET_HEIGHT = 68;
const PET_GAP = 8;
const ROW_STEP = PET_WIDTH + PET_GAP;
// Tower only: the drawing is 64px tall at the bottom of a 68px window, and most animals leave 12-20px of empty rows above their ears.
// 60 puts the heads about 8px (cat) under the feet above; the window overlaps the one above by 8px, which holds only that empty top
// margin, the feet, and the badge corner. The rabbit (ears reach the top row) is the one that touches, by at most 2px.
const TOWER_STEP = 60;
const DEFAULT_PET_SCALE = 100;

// Window, gap and row step at a size in percent; 100 gives the constants above.
function petSize(scale = DEFAULT_PET_SCALE) {
  const width = Math.round(PET_WIDTH * scale / 100);
  const height = Math.round(PET_HEIGHT * scale / 100);
  const gap = Math.round(PET_GAP * scale / 100);
  return { width, height, gap, step: width + gap };
}

// Vertical distance between the spots of a tower at a size in percent (the other shapes use height + gap).
function towerStep(scale = DEFAULT_PET_SCALE) {
  return Math.round(TOWER_STEP * scale / 100);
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

const TOOL_ORDER = ['claude-code', 'codex', 'openbot'];
const toolRank = (session) => { const at = TOOL_ORDER.indexOf(session.tool); return at < 0 ? TOOL_ORDER.length : at; };
// Tools outside the known three come last, one group per tool id (so each gets its own tower).
const toolKey = (session) => (toolRank(session) < TOOL_ORDER.length ? session.tool : `~${session.tool ?? ''}`);

// The geometry of one arrange shape. Every spot lies inside the work area and none overlap.
// row: one line going left from the basket. rows: that line, then the line above it when full (3 lines at most).
// tower: columns above the basket; a column never rises above half the work area, the next one starts to its left.
// columns lists the tower columns from the basket leftwards (bottom spot first); slots is the flat list, best spot first.
function shapeLayout(area, scale, shape) {
  const basket = basketPosition(area, scale);
  const { height, gap, step } = petSize(scale);
  const vstep = height + gap, tstep = towerStep(scale);
  const columns = Math.max(0, Math.floor((basket.x - area.x) / step));
  const left = (column) => basket.x - (column + 1) * step;
  const slots = [];
  let towers = null;
  if (shape === 'rows') {
    const lines = Math.min(MAX_ROWS, Math.floor((basket.y - area.y) / vstep) + 1);
    for (let line = 0; line < lines; line += 1) {
      for (let column = 0; column < columns; column += 1) slots.push({ x: left(column), y: basket.y - line * vstep });
    }
  } else if (shape === 'tower') {
    const room = Math.floor((basket.y - area.y) / tstep);
    // never fewer than 2 levels (when the screen has room), so a tower is still a tower on a short screen at a big pet size
    const tall = Math.max(1, Math.min(Math.max(2, Math.floor((area.height / 2 + gap) / tstep)), room + 1));
    towers = [];
    // the basket is the bottom of the first tower, so that tower holds one pet fewer
    towers.push(Array.from({ length: tall - 1 }, (_, i) => ({ x: basket.x, y: basket.y - (i + 1) * tstep })));
    for (let column = 0; column < columns; column += 1) {
      towers.push(Array.from({ length: tall }, (_, level) => ({ x: left(column), y: basket.y - level * tstep })));
    }
    for (const tower of towers) slots.push(...tower);
  } else {
    for (let column = 0; column < columns; column += 1) slots.push({ x: left(column), y: basket.y });
  }
  return { slots, towers };
}

function shapeSlots(area, scale, shape) { return shapeLayout(area, scale, shape).slots; }

// Tower: one tower per tool, in tool order from the basket leftwards. A tool taller than one tower continues in the next
// tower to its left. Returns the spot of each session, or null when the towers run out.
function towerSpots(list, towers) {
  const spots = {};
  let at = 0;
  for (let i = 0; i < list.length;) {
    while (at < towers.length && !towers[at].length) at += 1;
    if (at >= towers.length) return null;
    const key = toolKey(list[i]);
    let level = 0;
    while (i < list.length && toolKey(list[i]) === key) {
      if (level >= towers[at].length) { at += 1; level = 0; if (at >= towers.length) return null; continue; }
      spots[list[i].id] = towers[at][level]; level += 1; i += 1;
    }
    at += 1;
  }
  return spots;
}

function arrangePets(visible, resting, area, basketId, heldId, scale = DEFAULT_PET_SCALE, shape = 'row') {
  const basket = basketPosition(area, scale);
  const { slots, towers } = shapeLayout(area, scale, ARRANGE_SHAPES.includes(shape) ? shape : 'row');
  const ordered = [...visible].sort((a, b) => ((priority[a.state] ?? 2) - (priority[b.state] ?? 2)
    || (b.lastActivity ?? b.since) - (a.lastActivity ?? a.since) || a.id.localeCompare(b.id)));
  // Who stays on screen follows the state priority; where they stand follows the tool order (stable inside a tool).
  const byTool = (list) => list.map((s, n) => [s, n]).sort((a, b) => toolRank(a[0]) - toolRank(b[0]) || toolKey(a[0]).localeCompare(toolKey(b[0])) || a[1] - b[1]).map(([s]) => s);
  // The first count pets by priority; a dragged pet is never pushed out by a newer session.
  const keep = (count) => {
    const head = ordered.slice(0, count);
    const held = ordered.findIndex(({ id }) => id === heldId);
    if (held >= count && count) { head[count - 1] = ordered[held]; }
    return head;
  };
  let kept = [], spots = {};
  for (let count = Math.min(ordered.length, slots.length); count >= 0; count -= 1) {
    kept = byTool(keep(count));
    // Towers split by tool can run out of columns while spots stay empty. Then nobody goes to the basket for that:
    // the same tool order fills the spots one after another, ignoring the tower borders.
    const placed = towers ? towerSpots(kept, towers) : null;
    spots = placed || Object.fromEntries(kept.map(({ id }, index) => [id, slots[index]]));
    break;
  }
  const inside = new Set(kept.map(({ id }) => id));
  const targets = { ...spots, [basketId]: basket };
  return { visible: kept, resting: [...resting, ...ordered.filter(({ id }) => !inside.has(id))], targets };
}

module.exports = { ARRANGE_SHAPES, TOWER_STEP, towerStep, shapeSlots, PET_WIDTH, PET_HEIGHT, ROW_STEP, DEFAULT_PET_SCALE, petSize, rescaleAtFeet, basketPosition, clampToWorkArea, overlaps, arrangePets };
