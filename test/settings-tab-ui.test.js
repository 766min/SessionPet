const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const html = read('src/renderer/home/home.html');
const petCss = read('src/renderer/pet/style.css');
const petJs = read('src/renderer/pet/app.js');

test('the pending arrangement hint is stored as readable Korean', () => {
  const hint = html.match(/id="arrangeMode-pending"[^>]*>([^<]*)</);
  assert.equal(hint?.[1], '드래그가 끝나면 정렬 모드가 적용돼요.');
});

test('settings tab has the four groups in order', () => {
  const at = ['표시', '동작', '배치', '초기화'].map((t) => html.indexOf(`>${t}<`));
  assert.ok(at.every((i) => i > 0), 'every group heading exists');
  assert.deepEqual([...at].sort((a, b) => a - b), at, 'groups keep their order');
});

test('settings tab has the five controls with the agreed ranges', () => {
  assert.match(html, /id="opt-bubbleOpacity"[^>]*min="0"[^>]*max="100"|id="opt-bubbleOpacity"[^>]*max="100"[^>]*min="0"/);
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

test('pet size slider: 75-200 in steps of 25, shows its value, sits in the display group', () => {
  assert.match(html, /<input type="range" id="opt-petScale" min="75" max="200" step="25"/);
  assert.match(html, /<output id="v-petScale" for="opt-petScale">100%<\/output>/);
  assert.ok(html.indexOf('id="opt-petScale"') > html.indexOf('>표시<') && html.indexOf('id="opt-petScale"') < html.indexOf('>동작<'));
});

test('reset confirm lists pet size among the things that go back', () => {
  assert.match(html, /<b>되돌려요<\/b>[^<]*동물 크기/);
  assert.ok(!/<b>그대로 둬요<\/b>[^<]*동물 크기/.test(html));
  assert.match(read('src/renderer/home/home.js'), /petScale: 100, closeBubbleOnOutside: true, bubbleTextColor: 'auto' \}/);
});

test('home sends petScale through the same slider path as opacity and paints its value', () => {
  const js = read('src/renderer/home/home.js');
  assert.match(js, /bindSlider\('petScale', \$\('opt-petScale'\)/);
  assert.match(js, /\$\('v-petScale'\)\.textContent = `\$\{v\}%`/);
});

test('pet window scales drawing, emoji and badge with --ps and leaves the bubble alone', () => {
  assert.match(petCss, /--ps: 1;/);
  assert.match(petCss, /\.cat canvas \{ width: calc\(52px \* var\(--ps\)\); height: calc\(64px \* var\(--ps\)\)/);
  assert.match(petCss, /\.act \{[^}]*calc\(18px \* var\(--ps\)\)[^}]*calc\(11px \* var\(--ps\)\)/s);
  assert.match(petCss, /\.badge \{[^}]*calc\(16px \* var\(--ps\)\)/s);
  const bubble = petCss.slice(petCss.indexOf('.bubble {'));
  assert.ok(!/--ps/.test(bubble), 'nothing from the bubble on uses --ps');
  assert.match(petJs, /v\.petScale[^\n]*Math\.min\(200, Math\.max\(75, v\.petScale\)\) \/ 100/);
});

test('a cancelled slider gesture releases the drag state and shows the saved value again', () => {
  const js = read('src/renderer/home/home.js');
  assert.match(js, /addEventListener\('pointercancel', \(\) => \{ clearTimeout\(sendTimer\); sendTimer = null; setDragging\(false\); paintSettings\(cur\); \}\)/);
});


test('home has the close-on-outside switch and a usage guide that matches the real controls', () => {
  assert.match(html, /id="opt-closeBubbleOnOutside"/);
  assert.match(html, /<ul class="howto">/);
  for (const word of ['Shift', 'F8', 'Esc', '오른쪽']) assert.ok(html.includes(word), word);
  assert.match(read('src/renderer/home/home.js'), /change\('closeBubbleOnOutside'/);
});

test('bubble opacity goes down to 0%: shadow and tail fade with the background, text has no halo', () => {
  const petStyle = read('src/renderer/pet/style.css');
  const homeStyle = read('src/renderer/home/home.css');
  assert.match(petStyle, /box-shadow: 0 6px 20px rgba\(74, 48, 48, calc\(0\.18 \* var\(--bubble-a\)\)\)/);
  assert.match(petStyle, /\.tail[^}]*var\(--bg\)|border-top: 9px solid var\(--bg\)/);
  assert.ok(!/text-shadow/.test(petStyle + homeStyle), 'no text halo that grows when the background is pale');
  assert.match(homeStyle, /\.preview \{[^}]*rgba\(255, 249, 240, var\(--pv-a, \.88\)\)/);
  assert.match(petJs, /Math\.max\(0, v\.bubbleOpacity\)/);
  assert.ok(!/Math\.max\(40,/.test(petJs));
  assert.match(html, /0%면 말풍선 배경·그림자·꼬리가 사라져요/);
});


