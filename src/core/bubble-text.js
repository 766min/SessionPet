// Bubble text colour: dark text (the normal look) or light text for a see-through bubble over a dark background.
// The colour only changes when the background is almost see-through (LIGHT_MAX percent or less); above that the normal dark text stays.
// "auto" follows the Windows light/dark theme. The app never looks at what is behind the bubble.
// Loaded by the pet renderer and the home page (<script>) and by tests (require).
(function (root) {
  const LIGHT_MAX = 40; // bubble background opacity in percent: at or below this the light text can apply
  const MODES = ['auto', 'dark', 'light'];
  // mode: 'auto' | 'dark' | 'light', opacity: 0-100, systemDark: the Windows app theme is dark
  function useLightText(mode, opacity, systemDark) {
    if (!(opacity <= LIGHT_MAX)) return false;
    if (mode === 'light') return true;
    if (mode === 'dark') return false;
    return Boolean(systemDark);
  }
  const api = { LIGHT_MAX, MODES, useLightText };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.BubbleText = api;
})(typeof self === 'undefined' ? globalThis : self);
