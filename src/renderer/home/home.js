// Home window: choose which LLMs get pets and which animal each one wears, see what was found on this computer.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // main colour and emoji of each skin come from the shared table in skins.js
  const { Skins } = window;
  const swatch = (animal) => Skins.paletteNames(animal).map((name) => Skins.colors(animal, name).P);
  const emoji = (animal) => Skins.ANIMALS[animal]?.emoji || '';

  function sprite(animal, palette, run) {
    const s = document.createElement('span');
    s.className = 'spr' + (run ? ' run' : '');
    s.style.backgroundImage = `url(../../../assets/skins/${animal}-${palette}.png)`;
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  function status(p) {
    if (p.usesHook && !p.enabled) return '<span class="st off">○ 연결하려면 스위치를 켜세요</span>';
    if (p.usesHook && !p.sessions) return '<span class="st on">● 설정됨 · 앱에서 새 요청을 보내세요</span>';
    if (!p.found) return `<span class="st off">○ 이 컴퓨터에서 못 찾았어요</span>`;
    if (!p.enabled) return `<span class="st off">○ 꺼짐</span>`;
    if (!p.sessions) return `<span class="st on">● 연결됨 · 열린 세션 없음</span>`;
    const states = [];
    if (p.waiting) states.push(`<b>💗 ${p.waiting}개 응답 대기</b>`);
    if (p.working) states.push(`<b>🏃 ${p.working}개 작업 중</b>`);
    return `<span class="st on">● 연결됨 · 세션 ${p.sessions}개 · ${states.join(' · ') || '💤 모두 쉬는 중'}</span>`;
  }

  // Account plan limits: how much of each usage window is left. Only tools with plan windows get the block.
  const PLAN_TOOLS = new Set(['claude-code', 'codex']);
  const WINDOW_NAMES = { '5h': '5시간', week: '주간' };
  const windowName = (w) => WINDOW_NAMES[w.id] || (w.minutes % 60 ? `${w.minutes}분` : `${w.minutes / 60}시간`);

  function resetText(at, now = Date.now()) {
    if (!at) return '';
    const min = Math.max(1, Math.round((at - now) / 60000));
    if (min < 60) return `${min}분 뒤 초기화`;
    if (min < 24 * 60) return `${Math.round(min / 60)}시간 뒤 초기화`;
    const d = new Date(at);
    return `${d.getMonth() + 1}/${d.getDate()} ${'일월화수목금토'[d.getDay()]} 초기화`;
  }

  function limitsHTML(p) {
    if (!PLAN_TOOLS.has(p.id) || !p.found || !p.enabled) return '';
    const l = p.limits;
    if (!l) return '<div class="lims none" title="요금제 한도를 이 PC 기록에서 읽지 못했어요. API 키나 무료 요금제는 한도가 없을 수 있어요.">한도 정보 없음</div>';
    const rows = l.windows.map((w) => {
      const left = Math.max(0, Math.round(100 - w.usedPercent));
      const level = left <= 10 ? ' low' : left <= 30 ? ' mid' : '';
      return `<div class="lim${level}" title="${esc(windowName(w))} 한도 ${w.usedPercent}% 사용"><span class="lk">${esc(windowName(w))}</span>`
        + `<span class="lb"><i data-pct="${left}"></i></span><span class="lv">${left}% 남음</span><span class="lr">${esc(resetText(w.resetsAt))}</span></div>`;
    }).join('');
    return `<div class="lims">${l.plan ? `<span class="plan">${esc(l.plan)} 요금제</span>` : ''}${rows}</div>`;
  }

  let last = null;
  function render(d) {
    last = d;
    $('ver').textContent = `v${d.version}${d.packaged ? '' : ' · 개발 모드'}`;
    const ul = $('providers');
    const focused = document.activeElement && document.activeElement.id;
    // emptying the list shrinks the page for a moment: put the scroll spot back after the rebuild
    const scroller = document.querySelector('main');
    const scrollTop = scroller.scrollTop;
    ul.innerHTML = '';
    for (const p of d.providers) {
      const li = document.createElement('li');
      // an LLM that is off or missing wears no animal, so the others may pick its one
      const on = p.active ?? (p.enabled && p.found);
      const pickTitle = (a, v) => on
        ? `${esc(v.name)}${a === p.defaultAnimal ? ' (기본)' : ''}${p.takenBy?.[a] ? ` · ${esc(p.takenBy[a])}에서 사용 중` : ''}`
        : `${esc(v.name)} · 켜면 고를 수 있어요`;
      li.className = 'card' + (on ? '' : ' dim');
      li.innerHTML = `
        <div class="pic${on ? '' : ' none'}"></div>
        <div class="info">
          <div class="name"><b>${esc(p.name)}</b><span class="animal">${on ? `${emoji(p.animal)} ${esc(p.animalName)}` : '동물 없음'}</span></div>
          ${status(p)}
          ${limitsHTML(p)}
          <div class="path"><code title="${esc(p.dir)}">${esc(p.dir)}</code>${p.found ? `<button class="link" data-open="${esc(p.dir)}">폴더 열기</button>` : p.url ? `<button class="link" data-url="${esc(p.url)}">설치 안내</button>` : ''}</div>
          ${on ? `<div class="sw">${swatch(p.animal).map((c) => `<i data-c="${c}"></i>`).join('')}</div>` : ''}
          <div class="pick${on ? '' : ' off'}" role="radiogroup" aria-label="${esc(p.name)} 동물 고르기${on ? '' : ' (꺼져 있음)'}">${Object.entries(Skins.ANIMALS).map(([a, v]) =>
            `<button type="button" id="an-${p.id}-${a}" role="radio" aria-checked="${on && a === p.animal}" data-animal="${a}"${!on || p.takenBy?.[a] ? ' disabled' : ''} aria-label="${esc(v.name)}${on && p.takenBy?.[a] ? ` (${esc(p.takenBy[a])} 사용 중)` : ''}" title="${pickTitle(a, v)}"><i data-skin="${a}-${Skins.paletteNames(a)[0]}"></i></button>`).join('')}</div>
        </div>
        <label class="switch"><input type="checkbox" id="pv-${p.id}" ${p.enabled ? 'checked' : ''}><i></i><span class="sr">${esc(p.name)} 켜기</span></label>`;
      if (on) li.querySelector('.pic').append(sprite(p.animal, p.palettes[0], p.working > 0));
      li.querySelectorAll('.sw i').forEach((i) => { i.style.background = i.dataset.c; });
      li.querySelectorAll('.lb i').forEach((i) => { i.style.width = `${i.dataset.pct}%`; });
      li.querySelectorAll('.pick i').forEach((i) => { i.style.backgroundImage = `url(../../../assets/skins/${i.dataset.skin}.png)`; });
      li.querySelector('input').addEventListener('change', async (e) => {
        const result = await window.home.set('provider:' + p.id, e.target.checked);
        $('provider-error').textContent = result.error || '';
        render(result);
      });
      li.querySelectorAll('.pick button').forEach((b) => b.addEventListener('click', async () => {
        if (b.dataset.animal === p.animal || b.disabled) return;
        const result = await window.home.set('animal:' + p.id, b.dataset.animal);
        $('provider-error').textContent = result.error || '';
        render(result);
      }));
      ul.append(li);
    }
    const more = document.createElement('li');
    more.className = 'card more';
    more.innerHTML = `<div class="pic plus" aria-hidden="true">+</div><div class="info"><b>다른 LLM</b><span class="muted">다른 도구 연동은 GitHub에 요청해 주세요.</span></div>`;
    ul.append(more);
    ul.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => window.home.openFolder(b.dataset.open)));
    ul.querySelectorAll('[data-url]').forEach((b) => b.addEventListener('click', () => window.home.openLink(b.dataset.url)));
    // keep focus for the keyboard, but never scroll: updates arrive every few seconds and would pull the list back down
    if (focused) { const el = $(focused); if (el) el.focus({ preventScroll: true }); }
    scroller.scrollTop = scrollTop;

    const login = $('opt-login');
    login.checked = d.openAtLogin;
    login.disabled = !d.packaged;
    $('login-note').textContent = d.packaged ? '컴퓨터를 켜면 동물들이 바로 나와요' : '설치한 앱에서만 켤 수 있어요';
    $('opt-hook-prompts').checked = d.hookPrompts;
    $('opt-hook-prompts').disabled = d.hookControlsDisabled;
    $('btn-clear-hook-logs').disabled = d.hookControlsDisabled;
    $('hook-error').textContent = d.hookSetupError || '';
  }

  $('opt-login').addEventListener('change', async (e) => render(await window.home.set('openAtLogin', e.target.checked)));
  $('opt-hook-prompts').addEventListener('change', async (e) => {
    const result = await window.home.set('hookPrompts', e.target.checked);
    render(result);
    $('hook-result').textContent = result.error || '';
  });
  $('btn-clear-hook-logs').addEventListener('click', async () => {
    if (!window.confirm('Grok Build, Antigravity, Cursor의 Session Pet 훅 기록을 모두 지울까요? 도구의 원본 기록과 설정은 그대로예요.')) return;
    const result = await window.home.set('clearHookLogs', true);
    render(result);
    $('hook-result').textContent = result.error || 'Session Pet 훅 기록을 지웠어요.';
  });
  $('btn-reset').addEventListener('click', () => window.home.resetPositions());
  $('btn-quit').addEventListener('click', () => window.home.quit());
  $('btn-close').addEventListener('click', () => window.close());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.close(); });
  window.home.onUpdate((d) => { if (!document.activeElement || document.activeElement.tagName !== 'INPUT') render(d); });
  window.home.get().then(render);
})();
