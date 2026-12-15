// The speech bubble keeps one size: every cell is always drawn, empty ones show a dash,
// and the CSS fixes each cell's height. Checked on the source, since the page needs a window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const dir = path.join(__dirname, '..', 'src', 'renderer', 'pet');
const js = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(dir, 'style.css'), 'utf8');

test('empty cells fall back to a dash instead of disappearing', () => {
  assert.match(js, /const NONE = '—'/);
  assert.doesNotMatch(js, /if \(!p \|\| !p\.total\) return '';/, 'TODO row must stay when there is no list');
  assert.match(js, /esc\(s\.prompt \|\| NONE\)/);
  assert.match(js, /parts\.join\(''\) \|\| /, 'bottom line is always drawn');
  assert.match(js, /while \(rows\.length < HIST_ROWS\) rows\.push\('<li><\/li>'\)/, 'earlier steps are padded with blank lines, not dashes');
});

test('every cell has a fixed height and long text is cut', () => {
  for (const sel of ['.now', '.hist', '.task', '.foot', '.pg']) {
    // fixed heights follow the text size setting: calc(Npx * var(--ts))
    assert.match(css, new RegExp(`${sel.replace('.', '\\.')} \\{[^}]*height: (?:\\d+px|calc\\(\\d+px \\* var\\(--ts\\)\\))`), `${sel} needs a fixed height`);
  }
  assert.match(css, /\.body\.list \{ height: \d+px; \}/, 'basket list keeps a fixed height');
  assert.match(css, /\.foot \{[^}]*flex-wrap: nowrap/);
});

test('the bottom line shrinks the branch first and keeps model and folder readable', () => {
  assert.match(css, /\.foot \.br \{[^}]*flex-shrink: \d{2,}/);
  assert.match(css, /\.foot \.mdl, \.foot \.dir \{[^}]*min-width: \d+ch/);
});

test('opening down, the height limit uses the visible screen height when the main process sends it', () => {
  assert.match(js, /\(l\.visH \?\? l\.H\) - l\.catTop - l\.CAT_H/);
});
