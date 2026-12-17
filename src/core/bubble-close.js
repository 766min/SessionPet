// An open bubble closes when its pet window loses focus (the user clicked another app, the desktop or another pet).
// It stays open while the user is working with this very pet: dragging it or using its right-click menu.
function shouldCloseOnBlur({ enabled, open, dragging = false, menuOpen = false }) {
  return enabled === true && open === true && !dragging && !menuOpen;
}

module.exports = { shouldCloseOnBlur };
