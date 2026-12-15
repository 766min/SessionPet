const { petSize, DEFAULT_PET_SCALE } = require('./pet-placement');

// Shift-drag: pets (and the basket) standing on the dragged pet's display when the drag starts move together.
// items: [{ id, pos: { x, y }, displayId }] (window top-left corners)
function pickMembers(heldId, items) {
  const held = items.find((item) => item.id === heldId);
  if (!held) return [];
  const members = items.filter((item) => item.displayId === held.displayId);
  // The dragged pet always comes first so callers can treat it as the anchor.
  return [held, ...members.filter((item) => item !== held)].map(({ id, pos }) => ({ id, x: pos.x, y: pos.y }));
}

// Limit one shared offset so that every member stays inside the work area; the group stops as a whole at an edge.
function clampOffset(dx, dy, members, area, scale = DEFAULT_PET_SCALE) {
  if (!members.length) return { dx: 0, dy: 0 };
  const { width, height } = petSize(scale);
  const lowX = Math.max(...members.map((m) => area.x - m.x));
  const highX = Math.min(...members.map((m) => area.x + Math.max(0, area.width - width) - m.x));
  const lowY = Math.max(...members.map((m) => area.y - m.y));
  const highY = Math.min(...members.map((m) => area.y + Math.max(0, area.height - height) - m.y));
  // A group that fits is pulled fully inside the area (also when it comes from a taller display next door);
  // one that is wider or taller than the area cannot fit, so it only holds still instead of jumping.
  const limit = (value, low, high) => (low <= high ? Math.min(Math.max(value, low), high) : Math.min(Math.max(value, Math.min(low, 0)), Math.max(high, 0)));
  return { dx: limit(dx, lowX, highX), dy: limit(dy, lowY, highY) };
}

// Whether one shared offset can put every member inside the area (the group is not wider or taller than the area).
function fitsArea(members, area, scale = DEFAULT_PET_SCALE) {
  if (!members.length) return true;
  const { width, height } = petSize(scale);
  const span = (key, size) => Math.max(...members.map((m) => m[key])) - Math.min(...members.map((m) => m[key])) + size;
  return span('x', width) <= area.width && span('y', height) <= area.height;
}

function moveGroup(members, dx, dy, area, scale = DEFAULT_PET_SCALE) {
  const offset = clampOffset(dx, dy, members, area, scale);
  return members.map((m) => ({ id: m.id, x: m.x + offset.dx, y: m.y + offset.dy }));
}

module.exports = { pickMembers, clampOffset, moveGroup, fitsArea };
