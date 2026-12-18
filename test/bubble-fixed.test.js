// The speech bubble takes only the room its content needs: NOW and the earlier steps are as tall as their text
// (two lines at most), and the TODO row is not drawn when there is no list. TASK and the bottom line keep their
// fixed height. Checked on the source, since the page needs a window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const dir = path.join(__dirname, '..', 'src', 'renderer', 'pet');
const js = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'style.css'), 'utf8');
const rule = (sel) => (css.match(new RegExp(`(?:^|\\n)${sel.replace(/\./g, '\\.')} \\{([^}]*)\\}`)) || [])[1] || '';

test('an empty TODO or earlier-steps cell is not drawn', () => {
  assert.match(js, /if \(!p \|\| !p\.total\) return '';/, 'no TODO row without a list');
  assert.doesNotMatch(js, /class="pg none"/);
  assert.match(js, /if \(!rows\.length\) return '';/, 'no earlier-steps list when there is nothing to show');
  assert.doesNotMatch(js, /rows\.push\('<li><\/li>'\)/, 'no blank padding lines');
  assert.match(js, /esc\(s\.prompt \|\| NONE\)/);
  assert.match(js, /parts\.join\(''\) \|\| /, 'bottom line is always drawn');
});

test('NOW and the earlier steps have no fixed height, long text is still cut', () => {
  for (const sel of ['.now', '.hist']) assert.doesNotMatch(rule(sel), /(?:^|[\s;])height:/, `${sel} must size to its text`);
  assert.match(rule('.now'), /-webkit-line-clamp: 2/, 'NOW stays at two lines at most');
  assert.match(rule('.hist li'), /height: calc\(19px \* var\(--ts\)\)/, 'each earlier step is one line');
  assert.match(css, /\.now\.open, \.task\.open \{[^}]*height: auto/);
});

test('TASK, the bottom line and the TODO bar keep their fixed height', () => {
  for (const sel of ['.task', '.foot', '.pg']) {
    // fixed heights follow the text size setting: calc(Npx * var(--ts))
    assert.match(css, new RegExp(`${sel.replace('.', '\\.')} \\{[^}]*height: (?:\\d+px|calc\\(\\d+px \\* var\\(--ts\\)\\))`), `${sel} needs a fixed height`);
  }
  assert.match(rule('.task'), /-webkit-line-clamp: 3/);
  assert.match(css, /\.body\.list \{ height: \d+px; \}/, 'basket list keeps a fixed height');
  assert.match(css, /\.foot \{[^}]*flex-wrap: nowrap/);
});

test('the full-text button still has a place when there are no earlier steps', () => {
  assert.match(js, /addExpander\('now', body\.querySelector\('\.hist'\) \|\| now, /);
});

test('the bottom line shrinks the branch first and keeps model and folder readable', () => {
  assert.match(css, /\.foot \.br \{[^}]*flex-shrink: \d{2,}/);
  assert.match(css, /\.foot \.mdl, \.foot \.dir \{[^}]*min-width: \d+ch/);
});

test('opening down, the height limit uses the visible screen height when the main process sends it', () => {
  assert.match(js, /\(l\.visH \?\? l\.H\) - l\.catTop - l\.CAT_H/);
});
