const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { isBubbleHit, CONTENT } = require('../src/core/bubble-hit');

const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

// a tiny fake tree: every node knows its parent and its class/tag
function node(tag, cls, parent) {
  const n = { tag, cls: (cls || '').split(' '), parent: parent || null };
  n.contains = (o) => { for (let x = o; x; x = x.parent) if (x === n) return true; return false; };
  n.closest = (sel) => {
    const rules = sel.split(',').map((s) => s.trim());
    const match = (el, r) => {
      const parts = r.split(' ');
      const last = parts[parts.length - 1];
      const hit = (e, p) => (p.startsWith('.') ? e.cls.includes(p.slice(1)) : e.tag === p);
      if (!hit(el, last)) return false;
      if (parts.length === 1) return true;
      for (let a = el.parent; a; a = a.parent) if (hit(a, parts[0])) return true;
      return false;
    };
    for (let x = n; x; x = x.parent) if (rules.some((r) => match(x, r))) return x;
    return null;
  };
  return n;
}
const bubble = node('section', 'bubble');
const head = node('header', 'bubble-head', bubble);
const title = node('h1', 'title', head);
const close = node('button', 'close', head);
const body = node('div', 'body', bubble);
const rows = node('div', 'rows', body);
const task = node('p', 'task', rows);
const sep = node('span', 'sep', rows);
const foot = node('div', 'foot', body);
const footSpan = node('span', 'mdl', foot);
const outside = node('div', 'other');
body.id = 'body'; body.scrollHeight = 400; body.clientHeight = 262; body.clientWidth = 294;
body.getBoundingClientRect = () => ({ left: 8 });

test('at 1% and above the whole bubble takes clicks, as before', () => {
  for (const a of [1, 40, 88, 100]) {
    for (const el of [bubble, head, body, rows, sep, foot, task, close]) assert.equal(isBubbleHit(el, bubble, a), true, `${a}% ${el.cls}`);
  }
});

test('at 0% empty margins and background pass through', () => {
  for (const el of [bubble, head, body, rows, sep, foot]) assert.equal(isBubbleHit(el, bubble, 0), false, el.cls.join(' '));
});

test('at 0% text and buttons still take clicks and wheel scrolling', () => {
  for (const el of [title, close, task, footSpan]) assert.equal(isBubbleHit(el, bubble, 0), true, el.cls.join(' '));
});

test('at 0% the visible scroll bar takes clicks, the empty margin next to it does not', () => {
  assert.equal(isBubbleHit(body, bubble, 0, 8 + 294 + 3), true, 'on the scroll bar');
  assert.equal(isBubbleHit(body, bubble, 0, 8 + 100), false, 'empty margin left of the bar');
  body.scrollHeight = 200; // nothing overflows, so there is no bar
  assert.equal(isBubbleHit(body, bubble, 0, 8 + 294 + 3), false, 'no bar when the text fits');
  body.scrollHeight = 400;
});

test('outside the bubble or no target is never a hit', () => {
  assert.equal(isBubbleHit(outside, bubble, 0), false);
  assert.equal(isBubbleHit(outside, bubble, 88), false);
  assert.equal(isBubbleHit(null, bubble, 88), false);
});

test('pet renderer uses it and refreshes when the opacity changes', () => {
  const html = read('src/renderer/pet/index.html');
  const js = read('src/renderer/pet/app.js');
  assert.ok(html.includes('bubble-hit.js'));
  assert.match(js, /BubbleHit\.isBubbleHit\(target, bubble, bubbleA, e\.clientX\)/);
  assert.match(js, /BubbleHit\.isBubbleHit\(e\.target, bubble, bubbleA, e\.clientX\)/);
  assert.match(js, /bubbleA === 0 && overBubble/);
  assert.ok(CONTENT.includes('button') && CONTENT.includes('.task'));
});
