const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const html = read('src/renderer/home/home.html');
const petCss = read('src/renderer/pet/style.css');
const petJs = read('src/renderer/pet/app.js');

test('settings tab has the four groups in order', () => {
  const at = ['표시', '동작', '배치', '초기화'].map((t) => html.indexOf(`>${t}<`));
  assert.ok(at.every((i) => i > 0), 'every group heading exists');
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'groups keep their order');
});

test('settings tab has the five controls with the agreed ranges', () => {
  assert.match(html, /id="opt-bubbleOpacity"[^>]*min="40"[^>]*max="100"|id="opt-bubbleOpacity"[^>]*max="100"[^>]*min="40"/);
  for (const id of ['opt-alwaysOnTop', 'opt-arrangeMode', 'btn-reset-settings', 'rd-cancel', 'rd-ok']) {
    assert.ok(html.includes(`id="${id}"`), `${id} exists`);
  }
  for (const v of ['small', 'normal', 'large']) assert.ok(html.includes(`value="${v}"`));
  for (const v of ['1', '3']) assert.ok(html.includes(`name="displayHours" value="${v}"`));
});

test('pet bubble opacity only touches the background, text size is a variable', () => {
  assert.match(petCss, /--bubble-a:/);
  assert.match(petCss, /--bg: rgba\(255, ?249, ?240, ?var\(--bubble-a\)\)/);
  assert.match(petCss, /--ts:/);
  assert.match(petJs, /onSettings/);
});

test('a rejected settings request never reaches render() as a state', () => {
  const js = read('src/renderer/home/home.js');
  assert.match(js, /function renderIfState\(result\) \{ if \(result && Array\.isArray\(result\.providers\)\) render\(result\); \}/);
  assert.ok(!/^\s*render\(result\);/m.test(js), 'handlers must go through renderIfState');
});

test('the home screen no longer shows any plan limit line', () => {
  const js = read('src/renderer/home/home.js');
  const css = read('src/renderer/home/home.css');
  assert.ok(!/한도|PLAN_TOOLS|limitsHTML|p\.limits/.test(js), 'home.js has no limit rendering');
  assert.ok(!/\.lims|\.lim\b|\.lb\b/.test(css), 'home.css has no limit styles');
  assert.ok(!/한도/.test(read('src/renderer/home/home.html')));
});
