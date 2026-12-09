// One window = one cat = one session.
(function () {
  const pet = window.pet;
  const $ = (id) => document.getElementById(id);
  const catEl = $('cat'), bubble = $('bubble'), tail = $('tail');
  const isBasket = new URLSearchParams(location.search).get('animal') === 'basket';
  const sprite = isBasket ? null : window.PixelCat.Sprite($('sprite'));
  let s = null, L = null, open = false, selected = null;
  if (isBasket) catEl.classList.add('basket');

  // ---------- layout from the main process ----------
  pet.onLayout((l) => {
    L = l;
    open = l.open;
    catEl.setAttribute('aria-expanded', String(open));
    catEl.style.left = l.catLeft + 'px';
    catEl.style.top = l.catTop + 'px';
    bubble.hidden = !l.open;
    if (!l.open) return;
    syncHit();
    const bw = 310, gap = 14;
    const catMid = l.catLeft + l.CAT_W / 2;
    const left = Math.min(Math.max(catMid - bw / 2, 6), l.W - bw - 8);
    bubble.style.left = left + 'px';
    bubble.classList.toggle('down', l.dir === 'down');
    if (l.dir === 'up') { bubble.style.top = ''; bubble.style.bottom = (l.H - l.catTop + gap - 4) + 'px'; }
    else { bubble.style.bottom = ''; bubble.style.top = (l.catTop + l.CAT_H + gap) + 'px'; }
    bubble.style.maxHeight = (l.dir === 'up' ? l.catTop - gap - 4 : l.H - l.catTop - l.CAT_H - gap - 8) + 'px';
    tail.style.left = Math.min(Math.max(catMid - left - 8, 12), bw - 26) + 'px';
    render();
  });

  // ---------- while open, clicks pass through everything except the cat and the bubble ----------
  let overCat = false, overBubble = false;
  const syncHit = () => pet.hit(overCat || overBubble || down !== null);
  catEl.addEventListener('pointerenter', () => { overCat = true; syncHit(); });
  catEl.addEventListener('pointerleave', () => { overCat = false; syncHit(); });
  bubble.addEventListener('pointerenter', () => { overBubble = true; syncHit(); });
  bubble.addEventListener('pointerleave', () => { overBubble = false; syncHit(); });
  document.addEventListener('mousemove', (e) => {
    if (!open || down) return;
    // Electron forwards mouse moves from click-through windows.
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const onCat = catEl.contains(target), onBubble = bubble.contains(target);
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
    pet.dragStart({ x: e.clientX, y: e.clientY, cursor: true });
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
  // closes only with the X button, the cat itself or Esc; clicking elsewhere keeps it open
  $('close').addEventListener('click', () => setOpen(false));
  if (isBasket) $('body').addEventListener('click', (event) => {
    const back = event.target.closest('[data-basket-back]');
    const item = event.target.closest('[data-resting-id]');
    if (!back && !item) return;
    const previous = selected;
    selected = back ? null : item.dataset.restingId;
    render();
    const buttons = [...$('body').querySelectorAll('button')];
    (buttons.find((button) => button.dataset.restingId === previous) || buttons[0])?.focus();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { setOpen(false); catEl.focus(); } });
  window.addEventListener('pet-open', () => setOpen(true)); // screenshot mode

  function setOpen(v) {
    open = v;
    overBubble = false;
    catEl.setAttribute('aria-expanded', String(v));
    pet.setOpen(v);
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
    const maker = makerOf(s), mk = $('maker');
    mk.hidden = !maker;
    mk.className = `maker ${maker ? maker.id : ''}`;
    mk.textContent = maker ? maker.letter : '';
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
  // OpenBot runs models from several companies; the chick shows whose model it is using now
  const MAKERS = [
    { id: 'anthropic', name: 'Anthropic', letter: 'A', re: /claude|opus|sonnet|haiku|fable/i },
    { id: 'openai', name: 'OpenAI', letter: 'O', re: /gpt|codex|chatgpt|^o\d/i },
    { id: 'google', name: 'Google', letter: 'G', re: /gemini|gemma/i },
    { id: 'xai', name: 'xAI', letter: 'X', re: /grok/i },
    { id: 'meta', name: 'Meta', letter: 'M', re: /llama/i },
    { id: 'mistral', name: 'Mistral', letter: 'M', re: /mistral|mixtral|codestral/i },
    { id: 'deepseek', name: 'DeepSeek', letter: 'D', re: /deepseek/i },
  ];
  const makerOf = (s) => {
    const model = s.tool === 'openbot' ? s.model || s.tokens?.model : null;
    return model ? MAKERS.find((m) => m.re.test(model)) || null : null;
  };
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

  function progressHTML(s) {
    const p = s.progress;
    if (!p || !p.total) return '';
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
    if (model) parts.push(`<span title="모델">🧠 ${esc(model)}</span>`);
    if (s.branch) parts.push(`<span title="브랜치">🌿 <code>${esc(s.branch)}</code></span>`);
    if (t) {
      // "new" tokens leave out cache reads: re-reading the same conversation every step would swamp the number
      const fresh = Math.max(0, t.input - (t.cached || 0)) + t.output;
      const cost = typeof t.costUsd === 'number' ? ` · 약 $${t.costUsd < 0.01 ? '0.01 미만' : t.costUsd.toFixed(2)}` : '';
      const tip = `새로 쓴 토큰 ${n(fresh)} (입력 ${n(t.input - (t.cached || 0))} · 출력 ${n(t.output)})\n캐시 읽기 ${n(t.cached || 0)}${cost ? '\n$는 API 요금으로 쳤을 때의 참고값이에요' : ''}`;
      parts.push(`<span title="${esc(tip)}">🪙 ${compactTokens(fresh)} 토큰${cost}</span>`);
    }
    if (folder) parts.push(`<span title="${esc(folder)}">📁 ${esc(folderName(folder))}</span>`);
    return parts.length ? `<div class="foot">${parts.join('')}</div>` : '';
  }

  function render() {
    if (!s) return;
    if (!isBasket) return renderSession(s);
    const detail = s.resting.find((item) => item.id === selected);
    if (detail) return renderSession(detail, '<button type="button" class="resting-item" data-basket-back>← 쉬는 세션 목록</button>');
    selected = null;
    $('dot').className = 'dot';
    $('title').textContent = s.title;
    $('meta').textContent = `${s.resting.length}개 세션`;
    const list = s.resting.map((item) =>
      `<button type="button" class="resting-item" data-resting-id="${esc(item.id)}">${window.Skins.ANIMALS[item.animal]?.emoji || ''} ${esc(item.title)} <small>${esc(item.toolName)} · ${ago(Date.now() - item.since)} 전</small></button>`).join('');
    updateBody(list);
  }

  function updateBody(html) {
    const body = $('body');
    if (body.innerHTML === html) return;
    const focused = body.contains(document.activeElement) ? document.activeElement : null;
    const id = focused?.dataset.restingId;
    body.innerHTML = html;
    if (focused?.hasAttribute('data-basket-back')) body.querySelector('[data-basket-back]')?.focus();
    if (id) [...body.querySelectorAll('button')].find((button) => button.dataset.restingId === id)?.focus();
  }

  function renderSession(s, back = '') {
    const waiting = s.state === 'waiting', w = s.state === 'working', now = Date.now();
    $('dot').className = 'dot ' + (waiting ? 'wait' : w ? 'on' : '');
    $('title').textContent = s.title;
    // status chip: the state word in capitals like the row labels (💗 WAITING 3 min, 🤔 THINKING 12 min, 💤 ENDED 41 min ago)
    const ck = s.current && s.current.kind, t = agoEn(now - s.since);
    const status = waiting ? `💗 WAITING ${t}` : !w ? `💤 ENDED ${t} ago`
      : `${ck === '생각' ? '🤔 THINKING' : ck === '답변' ? '✍️ WRITING' : 'WORKING'} ${t}`;
    const maker = makerOf(s);
    $('meta').innerHTML = `<span class="chip ${waiting ? 'wait' : w ? 'run' : ''}">${esc(status)}</span>${esc(s.toolName || '')}` +
      (maker ? `<span class="mk"> · ${esc(maker.name)}</span>` : '');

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
    if (waiting) {
      const reason = WAIT_REASON[s.waitingFor] || '내 답이나 허락을 기다려요';
      nowRow = `<span class="lbl wait">WAIT</span><div><div class="now wait"><span class="em">💗</span>${esc(s.note || reason)}</div>${s.note ? `<ul class="hist"><li><span></span><span>${esc(reason)}</span></li></ul>` : ''}</div>`;
    } else if (w) {
      const histHTML = done.length ? `<ul class="hist">${done.slice(-2).reverse().map((t) =>
        `<li><span>${KIND_EMOJI[t.kind] || '🔧'}</span><span>${esc(say(t))}</span></li>`).join('')}</ul>` : '';
      nowRow = `<span class="lbl run">NOW</span><div><div class="now">${step(cur)}${kindTag(cur)}${esc(say(cur))}</div>${histHTML}</div>`;
    } else {
      nowRow = `<span class="lbl">LAST</span><div class="now rest"><span class="em">💤</span>${esc(s.note || '기록 없음')}</div>`;
    }
    const html =
      `<div class="rows">${nowRow}${progressHTML(s)}<span class="sep"></span>` +
      `<span class="lbl">TASK</span><p class="task">${esc(s.prompt || '알 수 없음')}</p></div>` + footHTML(s);
    if (isBasket) updateBody(back + html);
    else $('body').innerHTML = html;
    $('body').querySelectorAll('.bar i').forEach((i) => { i.style.width = i.dataset.pct + '%'; });
  }
  setInterval(() => { if (open && L && L.open) render(); }, 1000);
})();
