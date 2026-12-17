const assert = require('node:assert/strict');
const { test } = require('node:test');
const { shouldCloseOnBlur } = require('../src/core/bubble-close');
const { DISPLAY_DEFAULTS, displaySettings } = require('../src/core/display-settings');

test('an open bubble closes on blur when the option is on', () => {
  assert.equal(shouldCloseOnBlur({ enabled: true, open: true }), true);
});

test('nothing closes when the option is off or the bubble is already closed', () => {
  assert.equal(shouldCloseOnBlur({ enabled: false, open: true }), false);
  assert.equal(shouldCloseOnBlur({ enabled: true, open: false }), false);
  assert.equal(shouldCloseOnBlur({ enabled: undefined, open: true }), false);
});

test('dragging the pet or using its menu keeps the bubble', () => {
  assert.equal(shouldCloseOnBlur({ enabled: true, open: true, dragging: true }), false);
  assert.equal(shouldCloseOnBlur({ enabled: true, open: true, menuOpen: true }), false);
});

test('the close-on-outside option defaults to on and only accepts true or false', () => {
  assert.equal(DISPLAY_DEFAULTS.closeBubbleOnOutside, true);
  assert.equal(displaySettings({}).closeBubbleOnOutside, true);
  assert.equal(displaySettings({ closeBubbleOnOutside: false }).closeBubbleOnOutside, false);
  assert.equal(displaySettings({ closeBubbleOnOutside: 'no' }).closeBubbleOnOutside, true);
});

test('bubble opacity accepts 0 to 100 and keeps the default', () => {
  const { validDisplaySetting } = require('../src/core/display-settings');
  for (const ok of [0, 1, 40, 88, 100]) assert.equal(validDisplaySetting('bubbleOpacity', ok), true, String(ok));
  for (const bad of [-1, 101, 40.5, '40', null, NaN, undefined]) assert.equal(validDisplaySetting('bubbleOpacity', bad), false, String(bad));
  assert.equal(DISPLAY_DEFAULTS.bubbleOpacity, 88);
  assert.equal(displaySettings({ bubbleOpacity: 0 }).bubbleOpacity, 0);
  assert.equal(displaySettings({ bubbleOpacity: 40 }).bubbleOpacity, 40);
  assert.equal(displaySettings({ bubbleOpacity: 100 }).bubbleOpacity, 100);
  assert.equal(displaySettings({ bubbleOpacity: 150 }).bubbleOpacity, 88);
});
