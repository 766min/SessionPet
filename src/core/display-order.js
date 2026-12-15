const { petSize, clampToWorkArea } = require('./pet-placement');
const { validReferenceDisplay } = require('./display-settings');

const bounds = (display) => display.bounds ?? display.workArea;

// Displays from left to right; the one higher up comes first when they share the same left edge.
function orderDisplays(displays) {
  return [...displays].sort((a, b) => bounds(a).x - bounds(b).x || bounds(a).y - bounds(b).y || a.id - b.id);
}

// The display after `current` in left-to-right order; the last one wraps to the first.
// One display (or none) gives back that display: there is nowhere to go.
function nextDisplay(displays, current) {
  const ordered = orderDisplays(displays);
  if (ordered.length < 2) return ordered[0] ?? null;
  const index = ordered.findIndex((display) => display.id === current?.id);
  return ordered[(index + 1) % ordered.length];
}

// Keep the same relative spot inside the screen (a pet in the bottom right corner stays there), then pull it on screen.
function mapToArea(pos, from, to, scale) {
  const { width, height } = petSize(scale);
  const ratio = (value, start, size, own) => {
    const room = size - own;
    return room > 0 ? Math.min(1, Math.max(0, (value - start) / room)) : 0;
  };
  const x = to.x + Math.round(ratio(pos.x, from.x, from.width, width) * Math.max(0, to.width - width));
  const y = to.y + Math.round(ratio(pos.y, from.y, from.height, height) * Math.max(0, to.height - height));
  return clampToWorkArea({ x, y }, to, scale);
}

// What settings.json keeps to remember the display the pets live on.
function referenceOf(display) {
  const { x, y, width, height } = bounds(display);
  return { id: display.id, x, y, width, height };
}

// The saved display if it is still connected (by id, else by the same screen rectangle); otherwise the primary one.
function resolveReference(displays, saved, primary) {
  if (!validReferenceDisplay(saved)) return primary;
  const same = (display) => {
    const b = bounds(display);
    return b.x === saved.x && b.y === saved.y && b.width === saved.width && b.height === saved.height;
  };
  return displays.find((display) => display.id === saved.id) ?? displays.find(same) ?? primary;
}

module.exports = { orderDisplays, nextDisplay, mapToArea, referenceOf, resolveReference };
