// Pixel basket on a 32 x 28 grid: holds resting sessions.
// draw(canvas, { peek: [{ kind: 'cat'|'hamster'|'chick'|'dog'|'monkey'|'rabbit'|'quokka'|'capybara'|'squirrel', W, P }], count, zzz, scale })
(function () {
  const BW = 32, BH = 28;
  const C = {
    K: '#4a3030', r: '#a8683a', R: '#c98a4e', l: '#e2ad6e', h: '#f3cf94', d: '#9a6238',
    k: '#2e1f1f', B: '#f9b0a8', G: '#6cc46a', g: '#3f9a4a', N: '#e8553f', O: '#f39a3a', w: '#ffffff', u: '#9a8a80',
  };
  const DIG = {
    0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'],
    3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'],
    6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'],
    9: ['111', '101', '111', '001', '111'],
  };
  const Z = ['1111', '0011', '0110', '1111'];

  function grid(o = {}) {
    const g = Array.from({ length: BH }, () => Array(BW).fill(null));
    const set = (x, y, c) => { if (x >= 0 && x < BW && y >= 0 && y < BH) g[y][x] = c; };
    const pattern = (rows, x0, y0, c) => rows.forEach((row, dy) => [...row].forEach((v, dx) => { if (v === '1') set(x0 + dx, y0 + dy, c); }));

    // handle (behind everything)
    for (let y = 2; y < 16; y++) for (let x = 0; x < BW; x++) {
      const d = Math.hypot(x + 0.5 - 16, y + 0.5 - 17);
      if (d >= 10.6 && d <= 13.4) set(x, y, d > 12.5 || d < 11.5 ? 'K' : 'r');
    }

    // sleepy heads peeking over the rim
    const peek = (o.peek || []).slice(0, 3);
    const xs = { 1: [16], 2: [11.5, 20.5], 3: [8, 16, 24] }[peek.length] || [];
    peek.forEach((p, i) => {
      const cx = xs[i], cy = 15, r = 4.9, col = (c) => (c === 'W' ? p.W : c === 'P' ? p.P : c);
      for (let y = 8; y < 15; y++) for (let x = Math.floor(cx - 6); x < cx + 6; x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d <= r) set(x, y, d > r - 1 ? 'K' : col('W'));
      }
      const L = Math.round(cx - 4), Rr = Math.round(cx + 3), top = 10;
      if (p.kind === 'cat') {
        // pointy ears
        set(L, top - 3, 'K'); set(L, top - 2, 'K'); set(L + 1, top - 2, 'K'); set(L, top - 1, 'K'); set(L + 1, top - 1, col('P')); set(L + 2, top - 1, 'K');
        set(Rr, top - 3, 'K'); set(Rr, top - 2, 'K'); set(Rr - 1, top - 2, 'K'); set(Rr, top - 1, 'K'); set(Rr - 1, top - 1, col('P')); set(Rr - 2, top - 1, 'K');
        set(L + 1, top, col('P')); set(Rr - 1, top, col('P'));
      } else if (p.kind === 'hamster') {
        // round ears
        [[L - 1, top - 1], [L, top - 2], [L + 1, top - 2], [L - 1, top]].forEach(([x, y]) => set(x, y, 'K')); set(L, top - 1, col('P'));
        [[Rr + 1, top - 1], [Rr, top - 2], [Rr - 1, top - 2], [Rr + 1, top]].forEach(([x, y]) => set(x, y, 'K')); set(Rr, top - 1, col('P'));
        for (let x = L + 1; x < Rr; x++) set(x, top, col('P'));
      } else if (p.kind === 'dog') {
        // floppy ears hanging down both sides
        for (let y = top - 1; y <= top + 2; y++) { set(L - 1, y, 'K'); set(L, y, col('P')); set(Rr + 1, y, 'K'); set(Rr, y, col('P')); }
        set(L, top - 2, 'K'); set(Rr, top - 2, 'K'); set(L - 1, top + 3, 'K'); set(Rr + 1, top + 3, 'K'); set(L, top + 3, 'K'); set(Rr, top + 3, 'K');
        set(Math.round(cx) - 1, 13, 'k'); set(Math.round(cx), 13, 'k');
      } else if (p.kind === 'monkey') {
        // round ears on the sides, coat over the forehead
        [[L - 2, top + 1], [L - 2, top + 2], [L - 1, top], [L - 1, top + 3]].forEach(([x, y]) => set(x, y, 'K')); set(L - 1, top + 1, col('P')); set(L - 1, top + 2, col('P'));
        [[Rr + 2, top + 1], [Rr + 2, top + 2], [Rr + 1, top], [Rr + 1, top + 3]].forEach(([x, y]) => set(x, y, 'K')); set(Rr + 1, top + 1, col('P')); set(Rr + 1, top + 2, col('P'));
        for (let x = L + 1; x < Rr; x++) set(x, top, col('P'));
      } else if (p.kind === 'rabbit') {
        // two long ears standing up
        [L, Rr - 2].forEach((x0) => {
          for (let y = top - 5; y < top; y++) { set(x0, y, 'K'); set(x0 + 1, y, col('P')); set(x0 + 2, y, y > top - 5 ? 'B' : col('P')); set(x0 + 3, y, 'K'); }
          set(x0 + 1, top - 6, 'K'); set(x0 + 2, top - 6, 'K');
        });
      } else if (p.kind === 'quokka') {
        // round ears with a coat cap, dark nose
        [[L - 1, top - 1], [L, top - 2], [L + 1, top - 2], [L - 1, top]].forEach(([x, y]) => set(x, y, 'K')); set(L, top - 1, col('P'));
        [[Rr + 1, top - 1], [Rr, top - 2], [Rr - 1, top - 2], [Rr + 1, top]].forEach(([x, y]) => set(x, y, 'K')); set(Rr, top - 1, col('P'));
        for (let x = L + 1; x < Rr; x++) set(x, top, col('P'));
        set(Math.round(cx) - 1, 13, 'k'); set(Math.round(cx), 13, 'k');
      } else if (p.kind === 'capybara') {
        // tiny ears, a blunt dark muzzle
        set(L, top - 1, 'K'); set(L + 1, top - 1, 'K'); set(Rr, top - 1, 'K'); set(Rr - 1, top - 1, 'K');
        set(L + 1, top, col('P')); set(Rr - 1, top, col('P'));
        for (let x = Math.round(cx) - 2; x <= Math.round(cx) + 1; x++) set(x, 14, col('P'));
      } else if (p.kind === 'squirrel') {
        // small pointed ears and a coat hood over the forehead
        set(L, top - 2, 'K'); set(L, top - 1, 'K'); set(L + 1, top - 1, col('P')); set(L + 2, top - 1, 'K');
        set(Rr, top - 2, 'K'); set(Rr, top - 1, 'K'); set(Rr - 1, top - 1, col('P')); set(Rr - 2, top - 1, 'K');
        for (let x = L + 1; x < Rr; x++) set(x, top, col('P'));
      } else {
        // chick: a sprout
        const m = Math.round(cx - 0.5);
        set(m, top - 1, 'g'); set(m, top - 2, 'g'); set(m - 1, top - 3, 'G'); set(m - 2, top - 3, 'G'); set(m + 1, top - 3, 'G'); set(m + 2, top - 3, 'G');
      }
      // closed eyes, blush, chick beak
      const e = Math.round(cx);
      set(e - 3, 12, 'k'); set(e - 2, 12, 'k'); set(e + 1, 12, 'k'); set(e + 2, 12, 'k');
      set(e - 4, 13, 'B'); set(e + 3, 13, 'B');
      if (p.kind === 'chick') { set(e - 1, 13, 'O'); set(e, 13, 'O'); }
    });

    // rim
    for (let x = 1; x < 31; x++) { set(x, 15, 'K'); set(x, 16, 'h'); set(x, 17, 'R'); set(x, 18, 'K'); }
    for (const x of [0, 31]) { set(x, 16, 'K'); set(x, 17, 'K'); }
    // body with weave
    for (let y = 19; y < 27; y++) {
      const a = 2 + Math.floor((y - 19) / 3), b = 29 - Math.floor((y - 19) / 3);
      for (let x = a; x <= b; x++) {
        const edge = x === a || x === b || y === 26;
        set(x, y, edge ? 'K' : ((Math.floor((x - 1) / 3) + Math.floor((y - 19) / 2)) % 2 ? 'l' : (y % 2 ? 'R' : 'd')));
      }
    }

    // count badge (top right)
    if (o.count != null) {
      const s = String(Math.min(o.count, 99)), w = s.length * 4 + 3, x0 = BW - w;
      for (let y = 0; y < 7; y++) for (let x = x0; x < BW; x++) {
        if ((y === 0 || y === 6) && (x === x0 || x === BW - 1)) continue;
        set(x, y, y === 0 || y === 6 || x === x0 || x === BW - 1 ? 'K' : 'N');
      }
      [...s].forEach((ch, i) => pattern(DIG[ch], x0 + 2 + i * 4, 1, 'w'));
    }

    // zzz (top left)
    if (o.zzz) { pattern(Z, 1, 5, 'u'); pattern(Z, 5, 1, 'u'); }
    return g;
  }

  function draw(canvas, o = {}) {
    const s = o.scale || 1, g = grid(o);
    canvas.width = BW * s; canvas.height = BH * s;
    const x = canvas.getContext('2d');
    x.clearRect(0, 0, canvas.width, canvas.height);
    g.forEach((row, y) => row.forEach((c, i) => { if (c) { x.fillStyle = C[c] || c; x.fillRect(i * s, y * s, s, s); } }));
    return canvas;
  }

  window.PixelBasket = { draw, BW, BH };
})();
