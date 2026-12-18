const ARRANGE_CORNERS = Object.freeze(['bottom-right', 'bottom-left', 'top-right', 'top-left']);

const DISPLAY_DEFAULTS = Object.freeze({
  bubbleOpacity: 88,
  textSize: 'normal',
  alwaysOnTop: true,
  displayHours: 3,
  arrangeMode: false,
  arrangeShape: 'row',
  arrangeCorner: ARRANGE_CORNERS[0],
  petScale: 100,
  closeBubbleOnOutside: true,
  bubbleTextColor: 'auto',
});

const validators = {
  bubbleOpacity: (value) => Number.isInteger(value) && value >= 0 && value <= 100,
  textSize: (value) => ['small', 'normal', 'large'].includes(value),
  alwaysOnTop: (value) => typeof value === 'boolean',
  displayHours: (value) => value === 1 || value === 3,
  arrangeMode: (value) => typeof value === 'boolean',
  // how the arranged pets stand: one row, several rows or a tower
  arrangeShape: (value) => ['row', 'rows', 'tower'].includes(value),
  arrangeCorner: (value) => ARRANGE_CORNERS.includes(value),
  // pet and emoji size in percent: 75 to 200 in steps of 25
  petScale: (value) => Number.isInteger(value) && value >= 75 && value <= 200 && value % 25 === 0,
  // an open bubble closes when the user clicks anywhere else (another app, the desktop, another pet)
  closeBubbleOnOutside: (value) => typeof value === 'boolean',
  // bubble text colour at low opacity: auto follows the Windows theme, dark / light force one
  bubbleTextColor: (value) => ['auto', 'dark', 'light'].includes(value),
};

function validDisplaySetting(key, value) {
  return Object.hasOwn(validators, key) && validators[key](value);
}

function displaySettings(saved) {
  return Object.fromEntries(Object.entries(DISPLAY_DEFAULTS).map(([key, fallback]) => [
    key, validDisplaySetting(key, saved[key]) ? saved[key] : fallback,
  ]));
}

// The display the pets live on after F8. It is saved in settings.json but is not a display setting:
// it is not in DISPLAY_DEFAULTS, so "reset settings" leaves it alone.
function validReferenceDisplay(value) {
  return Boolean(value) && typeof value === 'object' && Number.isInteger(value.id)
    && ['x', 'y', 'width', 'height'].every((key) => Number.isInteger(value[key]))
    && value.width > 0 && value.height > 0;
}

module.exports = { DISPLAY_DEFAULTS, displaySettings, validDisplaySetting, validReferenceDisplay };
