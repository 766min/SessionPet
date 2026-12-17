// Which part of the open bubble takes mouse clicks.
// At 1-100% opacity the whole bubble does. At 0% the background is invisible, so only the real content does
// (text, buttons, the close and fold buttons, the scroll text); empty margins let the click go to the window behind.
// Loaded by the pet renderer (<script>) and by tests (require).
(function (root) {
  const CONTENT = 'button, a, .title, .meta, .lbl, .now, .hist li, .pg, .task, .foot span, .resting-item';
  // target: the element under the pointer, bubble: the bubble element, opacity: 0-100
  function isBubbleHit(target, bubble, opacity) {
    if (!target || !bubble.contains(target)) return false;
    if (opacity > 0) return true;
    const el = typeof target.closest === 'function' ? target.closest(CONTENT) : null;
    return !!el && bubble.contains(el);
  }
  const BubbleHit = { CONTENT, isBubbleHit };
  if (typeof module === 'object' && module.exports) module.exports = BubbleHit;
  else root.BubbleHit = BubbleHit;
})(typeof window !== 'undefined' ? window : globalThis);
