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
          <div class="path"><code title="${esc(p.dir)}">${esc(p.dir)}</code>${p.found ? `<button class="link" data-open="${esc(p.dir)}">폴더 열기</button>` : p.url ? `<button class="link" data-url="${esc(p.url)}">설치 안내</button>` : ''}</div>
          ${on ? `<div class="sw">${swatch(p.animal).map((c) => `<i data-c="${c}"></i>`).join('')}</div>` : ''}
          <div class="pick${on ? '' : ' off'}" role="radiogroup" aria-label="${esc(p.name)} 동물 고르기${on ? '' : ' (꺼져 있음)'}">${Object.entries(Skins.ANIMALS).map(([a, v]) =>
            `<button type="button" id="an-${p.id}-${a}" role="radio" aria-checked="${on && a === p.animal}" data-animal="${a}"${!on || p.takenBy?.[a] ? ' disabled' : ''} aria-label="${esc(v.name)}${on && p.takenBy?.[a] ? ` (${esc(p.takenBy[a])} 사용 중)` : ''}" title="${pickTitle(a, v)}"><i data-skin="${a}-${Skins.paletteNames(a)[0]}"></i></button>`).join('')}</div>
        </div>
        <label class="switch"><input type="checkbox" id="pv-${p.id}" ${p.enabled ? 'checked' : ''}><i></i><span class="sr">${esc(p.name)} 켜기</span></label>`;
      if (on) li.querySelector('.pic').append(sprite(p.animal, p.palettes[0], p.working > 0));
      li.querySelectorAll('.sw i').forEach((i) => { i.style.background = i.dataset.c; });
      li.querySelectorAll('.pick i').forEach((i) => { i.style.backgroundImage = `url(../../../assets/skins/${i.dataset.skin}.png)`; });
      li.querySelector('input').addEventListener('change', async (e) => {
        const result = await window.home.set('provider:' + p.id, e.target.checked);
        $('provider-error').textContent = result.error || '';
        renderIfState(result);
      });
      li.querySelectorAll('.pick button').forEach((b) => b.addEventListener('click', async () => {
        if (b.dataset.animal === p.animal || b.disabled) return;
        const result = await window.home.set('animal:' + p.id, b.dataset.animal);
        $('provider-error').textContent = result.error || '';
        renderIfState(result);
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
    $('hook-prompts-row').hidden = !d.hooksSupported;
    $('hook-logs-row').hidden = !d.hooksSupported;
    $('opt-hook-prompts').checked = d.hookPrompts;
    $('opt-hook-prompts').disabled = d.hookControlsDisabled;
    $('btn-clear-hook-logs').disabled = d.hookControlsDisabled;
    $('hook-error').textContent = d.hookSetupError || '';
    syncSettings(d.settings);
    paintArrangeMode(d);
  }

  // ---------- 설정 탭: every change applies at once, there is no save button ----------
  const DEFAULTS = { bubbleOpacity: 88, textSize: 'normal', alwaysOnTop: true, displayHours: 3, arrangeMode: false, arrangeShape: 'row', arrangeCorner: 'bottom-right', petScale: 100, closeBubbleOnOutside: true, bubbleTextColor: 'auto' };
  const TEXT_SCALE = { small: 0.9, normal: 1, large: 1.25 };
  let cur = { ...DEFAULTS };     // the values the app has really saved
  const seq = {};                // newest request per key: an older answer never overwrites a newer choice
  let dragging = false;          // the slider is being dragged: do not move it from under the finger
  let draggingScale = false;      // same for the pet size slider
  const pending = new Set();     // keys with a request on the way: an old update must not flip them back

  function showError(key, msg) { const el = $('e-' + key); if (el) el.textContent = msg || ''; }

  function paintOpacity(v) {
    $('v-bubbleOpacity').textContent = `${v}%`;
    $('opt-bubbleOpacity').setAttribute('aria-valuetext', `${v}%`);
    document.documentElement.style.setProperty('--pv-a', String(v / 100));
    previewOpacity = v;
    paintPreviewText();
  }

  // the preview bubble shows the light text when the pets would (same rule as the real bubble)
  const darkTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let previewOpacity = 88, previewMode = 'auto';
  function paintPreviewText() { $('preview').classList.toggle('lt', BubbleText.useLightText(previewMode, previewOpacity, darkTheme.matches)); }
  darkTheme.addEventListener('change', paintPreviewText);

  function paintSize(v) {
    $('v-petScale').textContent = `${v}%`;
    $('opt-petScale').setAttribute('aria-valuetext', `${v}%`);
  }

  function paintSettings(v) {
    if (!draggingScale && !pending.has('petScale')) { $('opt-petScale').value = v.petScale; paintSize(v.petScale); }
    if (!dragging && !pending.has('bubbleOpacity')) { $('opt-bubbleOpacity').value = v.bubbleOpacity; paintOpacity(v.bubbleOpacity); }
    if (!pending.has('textSize')) {
      for (const r of document.querySelectorAll('input[name="textSize"]')) r.checked = r.value === v.textSize;
      document.documentElement.style.setProperty('--pv-s', String(TEXT_SCALE[v.textSize] || 1));
    }
    if (!pending.has('bubbleTextColor')) {
      for (const r of document.querySelectorAll('input[name="bubbleTextColor"]')) r.checked = r.value === v.bubbleTextColor;
      previewMode = v.bubbleTextColor; paintPreviewText();
    }
    if (!pending.has('displayHours')) for (const r of document.querySelectorAll('input[name="displayHours"]')) r.checked = Number(r.value) === v.displayHours;
    if (!pending.has('alwaysOnTop')) $('opt-alwaysOnTop').checked = !!v.alwaysOnTop;
    if (!pending.has('arrangeShape')) for (const r of document.querySelectorAll('input[name="arrangeShape"]')) r.checked = r.value === v.arrangeShape;
    if (!pending.has('arrangeCorner')) for (const r of document.querySelectorAll('input[name="arrangeCorner"]')) r.checked = r.value === v.arrangeCorner;
    if (!pending.has('closeBubbleOnOutside')) $('opt-closeBubbleOnOutside').checked = !!v.closeBubbleOnOutside;
  }

  function paintArrangeMode(state) {
    if (!state || pending.has('arrangeMode')) return;
    const mode = $('opt-arrangeMode');
    mode.checked = state.appliedArrangeMode;
    mode.disabled = state.settings.arrangeMode !== state.appliedArrangeMode;
    $('arrangeMode-pending').hidden = !mode.disabled;
  }

  // a failed request returns only { error }: never feed that to render(), or the cards would vanish
  function renderIfState(result) { if (result && Array.isArray(result.providers)) render(result); }

  function syncSettings(incoming) {
    if (incoming) cur = { ...DEFAULTS, ...incoming };
    paintSettings(cur);
  }

  // send one value; on failure say why beside the item and put the old value back
  async function change(key, value) {
    const n = (seq[key] = (seq[key] || 0) + 1);
    showError(key, '');
    pending.add(key);
    let result;
    try { result = await window.home.set(key, value); } catch { result = { error: '저장하지 못했어요. 잠시 뒤 다시 해 주세요.' }; }
    if (n !== seq[key]) return;     // a newer change is already on its way
    pending.delete(key);
    if (result.error) {
      showError(key, result.error);
      dragging = false;
      paintSettings(result.settings ? { ...DEFAULTS, ...result.settings } : cur);
      if (key === 'arrangeMode') paintArrangeMode(last);
    } else if (!result.settings) {
      cur = { ...cur, [key]: value };
    }
    if (result.settings) cur = { ...DEFAULTS, ...result.settings };
    renderIfState(result);
  }

  // one slider: while dragging the pets follow about ten times a second, and the final value is always sent on release
  function bindSlider(key, el, paint, setDragging) {
    let sendTimer = null, lastSent = 0;
    function send(final) {
      clearTimeout(sendTimer);
      const run = () => { lastSent = Date.now(); sendTimer = null; change(key, Number(el.value)); };
      const wait = 100 - (Date.now() - lastSent);
      if (final || wait <= 0) run(); else sendTimer = setTimeout(run, wait);
    }
    el.addEventListener('pointerdown', () => setDragging(true));
    el.addEventListener('input', () => { paint(Number(el.value)); send(false); });
    el.addEventListener('change', () => { setDragging(false); send(true); });
    el.addEventListener('blur', () => setDragging(false));
    // a cancelled touch or pen gesture sends no change: drop the pending send and show the saved value again
    el.addEventListener('pointercancel', () => { clearTimeout(sendTimer); sendTimer = null; setDragging(false); paintSettings(cur); });
    window.addEventListener('pointerup', () => setTimeout(() => setDragging(false), 0));
  }
  bindSlider('bubbleOpacity', $('opt-bubbleOpacity'), paintOpacity, (on) => { dragging = on; });
  bindSlider('petScale', $('opt-petScale'), paintSize, (on) => { draggingScale = on; });
  for (const r of document.querySelectorAll('input[name="textSize"]')) {
    r.addEventListener('change', () => { document.documentElement.style.setProperty('--pv-s', String(TEXT_SCALE[r.value] || 1)); change('textSize', r.value); });
  }
  for (const r of document.querySelectorAll('input[name="bubbleTextColor"]')) {
    r.addEventListener('change', () => { previewMode = r.value; paintPreviewText(); change('bubbleTextColor', r.value); });
  }
  for (const r of document.querySelectorAll('input[name="displayHours"]')) r.addEventListener('change', () => change('displayHours', Number(r.value)));
  $('opt-alwaysOnTop').addEventListener('change', (e) => change('alwaysOnTop', e.target.checked));
  $('opt-arrangeMode').addEventListener('change', (e) => change('arrangeMode', e.target.checked));
  for (const r of document.querySelectorAll('input[name="arrangeShape"]')) r.addEventListener('change', () => change('arrangeShape', r.value));
  for (const r of document.querySelectorAll('input[name="arrangeCorner"]')) r.addEventListener('change', () => change('arrangeCorner', r.value));
  $('opt-closeBubbleOnOutside').addEventListener('change', (e) => change('closeBubbleOnOutside', e.target.checked));

  // ---------- tabs ----------
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  const scrollOf = {};
  function selectTab(tab, focus) {
    const main = document.querySelector('main');
    const old = tabs.find((t) => t.getAttribute('aria-selected') === 'true');
    if (old) scrollOf[old.id] = main.scrollTop;
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      $(t.getAttribute('aria-controls')).hidden = !on;
    }
    main.scrollTop = scrollOf[tab.id] || 0;
    if (focus) tab.focus();
  }
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => selectTab(t));
    t.addEventListener('keydown', (e) => {
      const to = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      selectTab(tabs[to], true);
    });
  });

  // ---------- 설정 초기화: a confirm screen first; cancel changes nothing ----------
  const dialog = $('reset-dialog');
  let dialogFrom = null;
  function closeDialog() { dialog.hidden = true; (dialogFrom || $('btn-reset-settings')).focus(); dialogFrom = null; }
  $('btn-reset-settings').addEventListener('click', () => {
    dialogFrom = $('btn-reset-settings');
    $('ok-resetSettings').textContent = '';
    showError('resetSettings', '');
    dialog.hidden = false;
    $('rd-cancel').focus();
  });
  $('rd-cancel').addEventListener('click', closeDialog);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) closeDialog(); });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeDialog(); return; }
    if (e.key !== 'Tab') return;
    const f = [$('rd-cancel'), $('rd-ok')];
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[1].focus(); } else if (!e.shiftKey && i === 1) { e.preventDefault(); f[0].focus(); }
  });
  $('rd-ok').addEventListener('click', async () => {
    closeDialog();
    let result;
    try { result = await window.home.set('resetSettings', true); } catch { result = { error: '설정을 되돌리지 못했어요. 잠시 뒤 다시 해 주세요.' }; }
    if (result.error) showError('resetSettings', result.error);
    else $('ok-resetSettings').textContent = '표시와 동작 설정을 기본값으로 되돌렸어요.';
    if (result.settings) cur = { ...DEFAULTS, ...result.settings };
    else if (!result.error) cur = { ...DEFAULTS };
    paintSettings(cur);
    renderIfState(result);
  });

  $('opt-login').addEventListener('change', async (e) => {
    showError('openAtLogin', '');
    let result;
    try { result = await window.home.set('openAtLogin', e.target.checked); } catch { result = { error: '저장하지 못했어요. 잠시 뒤 다시 해 주세요.' }; }
    showError('openAtLogin', result.error);
    if (result.error && !result.providers) e.target.checked = !e.target.checked;
    renderIfState(result);
  });
  $('opt-hook-prompts').addEventListener('change', async (e) => {
    const result = await window.home.set('hookPrompts', e.target.checked);
    renderIfState(result);
    $('hook-result').textContent = result.error || '';
  });
  $('btn-clear-hook-logs').addEventListener('click', async () => {
    if (!window.confirm('Grok Build, Antigravity, Cursor의 Session Pet 훅 기록을 모두 지울까요? 도구의 원본 기록과 설정은 그대로예요.')) return;
    const result = await window.home.set('clearHookLogs', true);
    renderIfState(result);
    $('hook-result').textContent = result.error || 'Session Pet 훅 기록을 지웠어요.';
  });
  $('btn-reset').addEventListener('click', () => window.home.resetPositions());
  $('btn-quit').addEventListener('click', () => window.home.quit());
  $('btn-close').addEventListener('click', () => window.close());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.hidden) window.close(); });
  window.home.onUpdate((d) => {
    if (dragging) paintArrangeMode(d);
    else render(d);
  });
  window.home.get().then((data) => {
    render(data);
    if (data.hookSetupError) {
      selectTab($('tab-settings'));
      $('hook-error').scrollIntoView({ block: 'center' });
    }
  });
})();
