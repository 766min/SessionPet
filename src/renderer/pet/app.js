// One window = one cat = one session.
(function () {
  const pet = window.pet;
  const $ = (id) => document.getElementById(id);
  const catEl = $('cat'), bubble = $('bubble'), tail = $('tail');
  const isBasket = new URLSearchParams(location.search).get('animal') === 'basket';
  const sprite = isBasket ? null : window.PixelCat.Sprite($('sprite'));
  let s = null, L = null, open = false, selected = null;
  if (isBasket) catEl.classList.add('basket');

  // ---------- settings from the main process: bubble opacity and text size ----------
  // Only two CSS variables change. Nothing is rebuilt, so dragging the slider on the home screen never makes the bubble flicker.
  const TEXT_SCALE = { small: 0.9, normal: 1, large: 1.25 };
  let textSize = 'normal', bubbleA = 88, textMode = 'auto', systemDark = false; // bubbleA: opacity in percent; at 0 only the content takes clicks
  function applySettings(v) {
    if (!v) return;
    const root = document.documentElement.style;
    if (Number.isFinite(v.bubbleOpacity)) {
      bubbleA = Math.min(100, Math.max(0, v.bubbleOpacity));
      root.setProperty('--bubble-a', String(bubbleA / 100));
      if (bubbleA === 0 && overBubble) { overBubble = false; syncHit(); } // the next mouse move decides again
    }
    if (BubbleText.MODES.includes(v.bubbleTextColor)) textMode = v.bubbleTextColor;
    if (typeof v.systemDark === 'boolean') systemDark = v.systemDark;
    // light text only at low opacity (and on auto only in Windows dark mode): the class swaps the text colour variables in style.css
    document.documentElement.classList.toggle('lt', BubbleText.useLightText(textMode, bubbleA, systemDark));
    if (Number.isFinite(v.petScale)) root.setProperty('--ps', String(Math.min(200, Math.max(75, v.petScale)) / 100));
    if (TEXT_SCALE[v.textSize] && v.textSize !== textSize) {
      textSize = v.textSize;
      root.setProperty('--ts', String(TEXT_SCALE[textSize]));
      lastBody = null; // cells change size: draw again and check again what is cut off
      if (open && L && L.open) render();
    }
  }
  if (pet.onSettings) pet.onSettings(applySettings);

  // ---------- layout from the main process ----------
  pet.onLayout((l) => {
    L = l;
    open = l.open;
    catEl.setAttribute('aria-expanded', String(open));
    catEl.style.left = l.catLeft + 'px';
    catEl.style.top = l.catTop + 'px';
    bubble.hidden = !l.open;
    if (!l.open) { expanded.clear(); return; } // closed from the main process (click elsewhere): start folded next time
    syncHit();
    const bw = 310, gap = 14;
    const catMid = l.catLeft + l.CAT_W / 2;
    const left = Math.min(Math.max(catMid - bw / 2, 6), l.W - bw - 8);
    bubble.style.left = left + 'px';
    bubble.classList.toggle('down', l.dir === 'down');
    if (l.dir === 'up') { bubble.style.top = ''; bubble.style.bottom = (l.H - l.catTop + gap - 4) + 'px'; }
    else { bubble.style.bottom = ''; bubble.style.top = (l.catTop + l.CAT_H + gap) + 'px'; }
    // opening down, the window can hang below the screen: limit by the visible height (visH) when the main process sends it
    bubble.style.maxHeight = (l.dir === 'up' ? l.catTop - gap - 4 : (l.visH ?? l.H) - l.catTop - l.CAT_H - gap - 8) + 'px';
    tail.style.left = Math.min(Math.max(catMid - left - 8, 12), bw - 26) + 'px';
    render();
  });

  // ---------- while open, clicks pass through everything except the cat and the bubble ----------
  let overCat = false, overBubble = false;
  const syncHit = () => pet.hit(overCat || overBubble || down !== null);
  catEl.addEventListener('pointerenter', () => { overCat = true; syncHit(); });
  catEl.addEventListener('pointerleave', () => { overCat = false; syncHit(); });
  bubble.addEventListener('pointerenter', (e) => { overBubble = BubbleHit.isBubbleHit(e.target, bubble, bubbleA, e.clientX); syncHit(); });
  bubble.addEventListener('pointerleave', () => { overBubble = false; syncHit(); });
  document.addEventListener('mousemove', (e) => {
    if (!open || down) return;
    // Electron forwards mouse moves from click-through windows.
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const onCat = catEl.contains(target), onBubble = BubbleHit.isBubbleHit(target, bubble, bubbleA, e.clientX);
    if (onCat === overCat && onBubble === overBubble) return;
    overCat = onCat;
    overBubble = onBubble;
    syncHit();
  });

  // ---------- drag to move, click to open ----------
  let down = null, moved = false;
  catEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || down) return;
    down = { x: e.screenX, y: e.screenY, pointerId: e.pointerId }; moved = false;
    catEl.setPointerCapture(e.pointerId);
    pet.dragStart({ x: e.clientX, y: e.clientY, cursor: true, shift: e.shiftKey });
    syncHit();
  });
  catEl.addEventListener('pointermove', (e) => {
    if (down?.pointerId !== e.pointerId) return;
    if (e.buttons === 0) return finishDrag(e); // button released outside the window
    moveDrag(e);
  });
  function moveDrag(e) {
    if (!moved && Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4) {
      moved = true;
    }
    if (moved) pet.dragMove();
  }
  function finishDrag(e) {
    if (down?.pointerId !== e.pointerId) return;
    if (e.type === 'pointerup') moveDrag(e);
    pet.dragEnd(moved);
    down = null;
    syncHit();
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) catEl.addEventListener(event, finishDrag);
  catEl.addEventListener('click', (e) => { if (moved && e.detail) { moved = false; return; } setOpen(!open); });
  catEl.addEventListener('contextmenu', (e) => { e.preventDefault(); pet.menu(); });
  catEl.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 40 : 10, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    const from = { x: window.screenX + (L ? L.catLeft : 0), y: window.screenY + (L ? L.catTop : 0) };
    pet.dragStart(from); pet.dragMove({ x: from.x + d[0], y: from.y + d[1] }); pet.dragEnd(true);
  });
  // closes with the X button, the cat itself or Esc. Clicking elsewhere closes it too: the main process sees this window lose focus
  // (see the blur handler in main.js; the home screen has an option to turn that off).
  $('close').addEventListener('click', () => setOpen(false));
  if (isBasket) $('body').addEventListener('click', (event) => {
    const back = event.target.closest('[data-basket-back]');
    const item = event.target.closest('[data-resting-id]');
    if (!back && !item) return;
    const previous = selected;
    selected = back ? null : item.dataset.restingId;
    expanded.clear();
    render();
    const buttons = [...$('body').querySelectorAll('button')];
    (buttons.find((button) => button.dataset.restingId === previous) || buttons[0])?.focus();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { setOpen(false); catEl.focus(); } });
  window.addEventListener('pet-open', () => setOpen(true)); // screenshot mode

  function setOpen(v) {
    open = v;
    if (!v) expanded.clear();
    overBubble = false;
    catEl.setAttribute('aria-expanded', String(v));
    pet.setOpen(v);
  }

  // ---------- clipped text: the small button under it opens the whole text ----------
  const expanded = new Set();   // 'title' | 'now' | 'task' | 'foot'
  let lastBody = null;          // html last drawn into the body: same html means nothing to redo (keeps focus and scroll)
  const cut = (el) => el && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
  function toggleExpand(key) {
    if (expanded.has(key)) expanded.delete(key); else expanded.add(key);
    lastBody = null;
    render();
    const again = document.querySelector(`[data-x="${key}"]`);
    if (again) again.focus();
  }
  $('xtitle').addEventListener('click', () => toggleExpand('title'));
  $('body').addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (b) toggleExpand(b.dataset.x); });
  function addExpander(key, cell, clipped) {
    if (!cell || !(expanded.has(key) || clipped)) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'xbtn'; b.dataset.x = key;
    b.setAttribute('aria-expanded', String(expanded.has(key)));
    b.textContent = expanded.has(key) ? '접기' : '전체 보기';
    cell.after(b);
  }
  function markCut() {
    const body = $('body');
    const now = body.querySelector('.now');
    addExpander('now', body.querySelector('.hist'), expanded.has('now') || cut(now) || [...body.querySelectorAll('.hist li span:last-child')].some(cut));
    addExpander('task', body.querySelector('.task'), cut(body.querySelector('.task')));
    addExpander('foot', body.querySelector('.foot'), [...body.querySelectorAll('.foot span')].some(cut));
  }
  function markTitleCut() {
    const t = $('title'), b = $('xtitle');
    t.classList.toggle('open', expanded.has('title'));
    const show = expanded.has('title') || cut(t);
    b.hidden = !show;
    b.setAttribute('aria-expanded', String(expanded.has('title')));
    b.textContent = expanded.has('title') ? '▴' : '▾';
    b.title = b.ariaLabel = expanded.has('title') ? '제목 줄이기' : '제목 전체 보기';
  }

  // ---------- data ----------
  pet.onSession((x) => {
    s = x;
    if (isBasket) {
      // each sleeper keeps the colours it wore on the desktop (shared table in skins.js)
      const peek = s.resting.slice(0, 3).map(({ animal, palette }) => {
        const { W, P } = window.Skins.colors(animal, palette);
        return { kind: animal, W, P };
      });
      window.PixelBasket.draw($('sprite'), { peek, count: s.resting.length, zzz: s.resting.length >= 3 });
      const label = `바구니 · 쉬는 세션 ${s.resting.length}개`;
      catEl.title = label;
      catEl.setAttribute('aria-label', label);
      if (open && L?.open) render();
      return;
    }
    const w = s.state === 'working', waiting = s.state === 'waiting';
    sprite.set(waiting ? 'waiting' : w ? 'working' : 'idle');
    // small emoji over the pet, so the current kind of work shows without opening the bubble
    const act = $('act');
    const emoji = waiting ? '💗' : w ? (KIND_EMOJI[s.current?.kind] || '🏃') : '';
    act.hidden = !emoji;
    if (act.textContent !== emoji) act.textContent = emoji;
    act.classList.toggle('wait', waiting);
    const label = `[${s.title}] ${waiting ? '나를 기다리는 중' : w ? `작업 중${s.current?.kind ? ` (${kindEn(s.current.kind)})` : ''}` : '쉬는 중'}`;
    catEl.title = label;
    catEl.setAttribute('aria-label', `${s.toolName || ''} ${label}. 눌러서 보기`);
    if (open && L && L.open) render();
  });

  function ago(ms) {
    const sec = Math.max(0, Math.floor(ms / 1000));
    if (sec < 60) return `${sec}초`;
    const m = Math.floor(sec / 60);
    if (m < 60) return `${m}분`;
    return `${Math.floor(m / 60)}시간 ${m % 60}분`;
  }
  // the status chip reads in English, like the step labels: 12 min, 1 h 5 min
  function agoEn(ms) {
    const m = Math.floor(Math.max(0, ms) / 60000);
    if (m < 1) return '<1 min';
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  }
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const KIND_EMOJI = {
    '생각': '🤔', '답변': '✍️', 'MCP': '🔌', '메모리': '🧠', '서버': '🖥️', '웹': '🌐', '수정': '✏️',
    '명령': '⌨️', '읽기': '📖', '검색': '🔍', '도우미': '🤝', '할 일': '📋', '스킬': '🧩', '대기': '⏳',
  };
  // readers name step kinds in Korean; the bubble tags the current step with an English kind label
  const KIND_EN = {
    '생각': 'THINKING', '답변': 'WRITING', 'MCP': 'MCP', '메모리': 'MEMORY', '서버': 'SERVER', '웹': 'WEB', '수정': 'EDIT',
    '명령': 'COMMAND', '읽기': 'READ', '검색': 'SEARCH', '도우미': 'AGENT', '할 일': 'TODO', '스킬': 'SKILL', '대기': 'WAIT', '도구': 'TOOL',
  };
  const kindEn = (k) => KIND_EN[k] || k || '';
  // why a session waits for the user
  const WAIT_REASON = {
    'input needed': '내 답이나 허락을 기다려요',
    'dialog open': '확인 창에서 내 선택을 기다려요',
    'goal proposal': '계획(목표) 확인을 기다려요',
    'sandbox request': '권한 허락을 기다려요',
    permission: '권한 허락을 기다려요',
  };
  // full paths are long; inside a step only the file name matters
  const shortPath = (t) => String(t ?? '').replace(/(?:[A-Za-z]:)?[\\/]?(?:[^\\/\s]+[\\/])+([^\\/\s]+)/g, '$1');
  // the folder shows only its own name; the full path is on hover
  const folderName = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || String(p || '');

  // every cell is always drawn: empty content shows a dash so the bubble keeps one size
  const NONE = '—';
  const HIST_ROWS = 2;
  const histHTML = (items, tipFirst = false) => {
    const rows = items.slice(0, HIST_ROWS).map(([icon, text]) => `<li title="${esc(text)}"><span>${icon}</span><span>${esc(text)}</span></li>`);
    while (rows.length < HIST_ROWS) rows.push('<li></li>') // blank padding keeps the height; a dash is only for a wholly empty cell
    return `<ul class="hist${openCls('now')}">${rows.join('')}</ul>`;
  };

  const openCls = (key) => (expanded.has(key) ? ' open' : '');
  function progressHTML(s) {
    const p = s.progress;
    if (!p || !p.total) return `<span class="lbl">TODO</span><div class="pg none">${NONE}</div>`;
    const pct = Math.round((p.done / p.total) * 100);
    return `<span class="lbl">TODO</span><div class="pg" title="할 일 ${p.total}개 중 ${p.done}개 끝"><span class="bar"><i data-pct="${pct}"></i></span><span class="frac">${p.done}<small>/${p.total}</small></span></div>`;
  }

  const formatTokens = new Intl.NumberFormat('ko-KR');
  const compactTokens = (n) => (n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, '')}만` : formatTokens.format(n));

  // one quiet line at the bottom: model, branch, tokens, folder (details on hover)
  function footHTML(s) {
    const t = s.tokens, model = s.model || t?.model, folder = s.cwd || s.project;
    const n = (value) => formatTokens.format(value);
    const parts = [];
    if (model) parts.push(`<span class="mdl" title="모델">🧠 ${esc(model)}</span>`);
    if (s.branch) parts.push(`<span class="br" title="브랜치">🌿 <code>${esc(s.branch)}</code></span>`);
    if (t) {
      // "new" tokens leave out cache reads: re-reading the same conversation every step would swamp the number
      const fresh = Math.max(0, t.input - (t.cached || 0)) + t.output;
      const tip = `새로 쓴 토큰 ${n(fresh)} (입력 ${n(t.input - (t.cached || 0))} · 출력 ${n(t.output)})\n캐시 읽기 ${n(t.cached || 0)}`;
      parts.push(`<span class="tok" title="${esc(tip)}">🪙 ${compactTokens(fresh)} 토큰</span>`);
    }
    if (folder) parts.push(`<span class="dir" title="${esc(folder)}">📁 ${esc(folderName(folder))}</span>`);
    return `<div class="foot${openCls('foot')}">${parts.join('') || `<span class="none">${NONE}</span>`}</div>`;
  }

  function render() {
    if (!s) return;
    if (!isBasket) return renderSession(s);
    const detail = s.resting.find((item) => item.id === selected);
    $('body').classList.toggle('list', !detail); // the list keeps the height of the detail view and scrolls inside
    if (detail) return renderSession(detail, '<button type="button" class="resting-item" data-basket-back>← 쉬는 세션 목록</button>');
    selected = null;
    $('dot').className = 'dot';
    $('title').textContent = s.title;
    $('meta').textContent = `${s.resting.length}개 세션`;
    const list = s.resting.map((item) =>
      `<button type="button" class="resting-item" data-resting-id="${esc(item.id)}">${window.Skins.ANIMALS[item.animal]?.emoji || ''} ${esc(item.title)} <small>${esc(item.toolName)} · ${ago(Date.now() - item.since)} 전</small></button>`).join('');
    setBody(list);
    markTitleCut();
  }

  // redraw only when the html changed: a second-by-second redraw would drop the keyboard focus and the scroll spot
  function setBody(html) {
    const body = $('body');
    if (html === lastBody) return;
    const f = body.contains(document.activeElement) ? document.activeElement : null;
    const keep = f && { id: f.dataset.restingId, back: f.hasAttribute('data-basket-back'), x: f.dataset.x };
    const top = body.scrollTop;
    body.innerHTML = html;
    lastBody = html;
    body.querySelectorAll('.bar i').forEach((i) => { i.style.width = i.dataset.pct + '%'; });
    markCut();
    body.scrollTop = top;
    if (keep) {
      const buttons = [...body.querySelectorAll('button')];
      (buttons.find((b) => (keep.id && b.dataset.restingId === keep.id) || (keep.back && b.hasAttribute('data-basket-back')) || (keep.x && b.dataset.x === keep.x)))?.focus({ preventScroll: true });
    }
  }

  function renderSession(s, back = '') {
    const waiting = s.state === 'waiting', w = s.state === 'working', now = Date.now();
    $('dot').className = 'dot ' + (waiting ? 'wait' : w ? 'on' : '');
    $('title').textContent = s.title;
    // status chip: the state word in capitals like the row labels (💗 WAITING 3 min, 🤔 THINKING 12 min, 💤 ENDED 41 min ago)
    const ck = s.current && s.current.kind, t = agoEn(now - s.since);
    const status = waiting ? `💗 WAITING ${t}` : !w ? `💤 ENDED ${t} ago`
      : `${ck === '생각' ? '🤔 THINKING' : ck === '답변' ? '✍️ WRITING' : 'WORKING'} ${t}`;
    $('meta').innerHTML = `<span class="chip ${waiting ? 'wait' : w ? 'run' : ''}">${esc(status)}</span>${esc(s.toolName || '')}`;

    // NOW row: the one thing to read first. Earlier steps sit under it, small and grey.
    const norm = (x) => (typeof x === 'string' ? { kind: '도구', text: x } : x);
    const say = (t) => (t.kind === '웹' ? t.text : shortPath(t.text));
    const hist = (s.steps || []).map(norm);
    const cur = s.current ? norm(s.current) : (hist[hist.length - 1] || { kind: '생각', text: 'Thinking' });
    const last = hist[hist.length - 1];
    const done = last && last.text === cur.text && last.kind === cur.kind ? hist.slice(0, -1) : hist;
    const step = (t) => `<span class="em">${KIND_EMOJI[t.kind] || '🔧'}</span>`;
    // "THINKING - Reviewing results": the kind label leads, the step sentence follows
    const kindTag = (t) => (kindEn(t.kind) ? `<span class="k">${esc(kindEn(t.kind))}</span><span class="dash">-</span>` : '');
    let nowRow;
    const nowCell = (cls, inner, tip) => `<div class="now ${cls}${openCls('now')}" title="${esc(tip)}">${inner}</div>`;
    if (waiting) {
      const reason = WAIT_REASON[s.waitingFor] || '내 답이나 허락을 기다려요';
      const text = s.note || reason;
      nowRow = `<span class="lbl wait">WAIT</span><div>${nowCell('wait', `<span class="em">💗</span>${esc(text)}`, text)}${histHTML(s.note ? [['', reason]] : [])}</div>`;
    } else if (w) {
      const earlier = done.slice(-HIST_ROWS).reverse().map((t) => [KIND_EMOJI[t.kind] || '🔧', say(t)]);
      nowRow = `<span class="lbl run">NOW</span><div>${nowCell('', `${step(cur)}${kindTag(cur)}${esc(say(cur))}`, `${kindEn(cur.kind)} ${say(cur)}`.trim())}${histHTML(earlier)}</div>`;
    } else {
      const text = s.note || '기록 없음';
      nowRow = `<span class="lbl">LAST</span><div>${nowCell('rest', `<span class="em">💤</span>${esc(text)}`, text)}${histHTML([])}</div>`;
    }
    const html =
      `<div class="rows">${nowRow}${progressHTML(s)}<span class="sep"></span>` +
      `<span class="lbl">TASK</span><div><p class="task${openCls('task')}" title="${esc(s.prompt || '')}">${esc(s.prompt || NONE)}</p></div></div>` + footHTML(s);
    setBody(back + html);
    markTitleCut();
  }
  setInterval(() => { if (open && L && L.open) render(); }, 1000);
})();
