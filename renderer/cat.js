// Pixel cat (approved design: apricot, fierce eyes while working), 26 x 33 grid.
// Based on the Prototype Builder sprite; the working motion is now running in place:
// legs take turns, the body bobs, the tail swings and dust puffs at the feet.
(function () {
  const GW = 26, GH = 32, HEAD = 5;
  const C = {
    K: '#4a3030', W: '#fff6ea', S: '#f3dfca', P: '#f4a27c', p: '#d9805c',
    E: '#f7b7b4', B: '#f9b0a8', k: '#2e1f1f', w: '#ffffff', R: '#e64b3c',
    D: '#6fb6ee', d: '#cfe8fb', H: '#ffffff', u: 'rgba(150,125,115,0.85)', U: 'rgba(150,125,115,0.5)'
  };
  // one color set per session cat: W/S = body + shade, P/p = patch + tail stripes, E = inner ear
  const PALETTES = {
    apricot:  {},
    gray:     { W: '#f4f3f6', S: '#dcd9e0', P: '#8e8b9b', p: '#6c697a', E: '#f2b9c0' },
    mint:     { W: '#f1fbf6', S: '#d4efe2', P: '#6fcaa5', p: '#4aa382' },
    lavender: { W: '#f8f4ff', S: '#e5dcf6', P: '#b39be6', p: '#8f76c9' },
    sky:      { W: '#f2f8ff', S: '#d9e8f7', P: '#7fb3e6', p: '#5a8fc6' },
    rose:     { W: '#fff4f6', S: '#f6dbe1', P: '#f08fa8', p: '#d16a86' },
  };
  const pick = new URLSearchParams(location.search).get('palette');
  Object.assign(C, PALETTES[pick] || {});

  function inTri(px, py, a, b, c) {
    const s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
    const pt = [px, py];
    const d1 = s(pt, a, b), d2 = s(pt, b, c), d3 = s(pt, c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  }
  function shrink(t, f) {
    const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
    return t.map(([x, y]) => [cx + (x - cx) * f, cy + (y - cy) * f + 0.6]);
  }

  // legs: [left, right] leg length in rows (0 = tucked, 1 = standing, 2 = stretched)
  function pixels({ squash = 0, face = 'idle', tail = 0, legs = [1, 1] }) {
    const H = 27;
    const g = Array.from({ length: H }, () => Array(GW).fill(''));
    const rx = 10.2 + squash * 0.9, ry = 7.2 - squash * 0.8;
    const cx = 11.5, cy = 22 - ry, top = cy - ry;
    const body = (x, y) => Math.pow(Math.abs((x - cx) / rx), 2.15) + Math.pow(Math.abs((y - cy) / ry), 2.15) <= 1;
    const earL = [[2.6, top + 2.6], [4.6, top - 4.3], [9.2, top + 0.6]];
    const earR = [[13.8, top + 0.6], [18.4, top - 4.3], [20.4, top + 2.6]];
    const inL = shrink(earL, 0.42), inR = shrink(earR, 0.42);
    const tailPts = [];
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const u = 1 - t;
      tailPts.push([u * u * 19.8 + 2 * u * t * 25.8 + t * t * (23.2 + tail), u * u * 20.2 + 2 * u * t * 19.5 + t * t * (11.5 + Math.abs(tail)), t]);
    }
    const tailAt = (x, y) => { for (const [tx, ty, t] of tailPts) if ((x - tx) ** 2 + (y - ty) ** 2 <= 1.25) return t; return -1; };

    const kind = Array.from({ length: H }, () => Array(GW).fill(''));
    for (let y = 0; y < H; y++) for (let x = 0; x < GW; x++) {
      const X = x + 0.5, Y = y + 0.5;
      if (body(X, Y)) kind[y][x] = 'body';
      else if (inTri(X, Y, ...earL)) kind[y][x] = inTri(X, Y, ...inL) ? 'earIn' : 'earL';
      else if (inTri(X, Y, ...earR)) kind[y][x] = inTri(X, Y, ...inR) ? 'earIn' : 'earR';
      else { const t = tailAt(X, Y); if (t >= 0) kind[y][x] = 'tail' + (Math.floor(t * 6) % 2); }
    }
    const filled = (x, y) => y >= 0 && y < H && x >= 0 && x < GW && kind[y][x] !== '';
    const isTail = (x, y) => filled(x, y) && kind[y][x].startsWith('tail');
    for (let y = 0; y < H; y++) for (let x = 0; x < GW; x++) {
      const k = kind[y][x], X = x + 0.5, Y = y + 0.5;
      if (!k) { if (filled(x + 1, y) || filled(x - 1, y) || filled(x, y + 1) || filled(x, y - 1)) g[y][x] = 'K'; continue; }
      if (k.startsWith('tail')) {
        const touchesBody = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => filled(x + dx, y + dy) && !isTail(x + dx, y + dy));
        g[y][x] = touchesBody ? 'K' : (k === 'tail1' ? 'p' : 'P');
      } else if (k === 'earL') g[y][x] = 'W';
      else if (k === 'earR') g[y][x] = 'P';
      else if (k === 'earIn') g[y][x] = 'E';
      else {
        const patch = ((X - 17) / 5.6) ** 2 + ((Y - (top + 1.6)) / 3.9) ** 2 < 1;
        const shade = (Y - cy) / ry > 0.62;
        g[y][x] = patch ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W');
      }
    }
    let by = 0; for (let y = 0; y < H; y++) if (kind[y].includes('body')) by = y;
    [[5, 6, 7], [15, 16, 17]].forEach((xs, i) => {
      const len = legs[i];
      if (len === 0) { xs.forEach((x) => { g[by + 1][x] = 'K'; }); return; }
      for (let r = 1; r <= len; r++) xs.forEach((x) => { g[by + r][x] = 'W'; });
      xs.forEach((x) => { g[by + len + 1][x] = 'K'; });
      for (let r = 0; r <= len; r++) { g[by + r][xs[0] - 1] = 'K'; g[by + r][xs[2] + 1] = 'K'; }
    });
    const sy = Math.round(top + 2);
    if (g[sy] && g[sy][5] === 'W') g[sy][5] = 'H';

    const oy = Math.round(cy) - 15;
    const put = (list, c) => list.forEach(([x, y]) => { const Y = y + oy; if (g[Y] && g[Y][x] !== undefined) g[Y][x] = c; });
    put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
    if (face === 'idle') {
      put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
      put([[9, 16], [10, 17], [11, 16], [12, 17], [13, 16]], 'k');
    } else {
      put([[5, 12], [6, 12], [7, 13], [8, 13], [17, 12], [16, 12], [15, 13], [14, 13]], 'k');
      put([[6, 14], [7, 14], [6, 15], [7, 15], [8, 15], [16, 14], [15, 14], [16, 15], [15, 15], [14, 15]], 'k');
      put([[7, 15], [15, 15]], 'w');
      put([[10, 17], [11, 16], [12, 17]], 'k');
      put([[15, 8], [17, 8], [16, 9], [15, 10], [17, 10]], 'R');
      put([[20, 11], [19, 12]], 'd'); put([[20, 12], [19, 13], [20, 13]], 'D');
    }
    return g;
  }

  function frame(opts, hop, dust) {
    const cv = document.createElement('canvas');
    cv.width = GW; cv.height = GH;
    const ctx = cv.getContext('2d');
    const sw = 16 - Math.max(0, hop) * 1.6;
    ctx.fillStyle = 'rgba(74,48,48,0.16)';
    ctx.fillRect(Math.round(11.5 - sw / 2), GH - 1, Math.round(sw), 1);
    ctx.fillRect(Math.round(11.5 - sw / 2) + 2, GH - 2, Math.round(sw) - 4, 1);
    const g = pixels(opts);
    for (let y = 0; y < g.length; y++) for (let x = 0; x < GW; x++) {
      const c = g[y][x]; if (!c) continue;
      ctx.fillStyle = C[c];
      ctx.fillRect(x, y + HEAD - hop - 1, 1, 1);
    }
    // dust puffs kicked out by the foot that just pushed off
    (dust || []).forEach(([x, y, c]) => { ctx.fillStyle = C[c]; ctx.fillRect(x, GH - 1 - y, 1, 1); });
    return cv;
  }

  const IDLE = [frame({ face: 'idle' }, 0)];
  // run in place: left push, gather, right push, gather (12 fps)
  const DL = [[1, 1, 'u'], [2, 1, 'u'], [0, 2, 'U'], [1, 3, 'U']];
  const DR = [[23, 1, 'u'], [24, 1, 'u'], [25, 2, 'U'], [24, 3, 'U']];
  const RUN = [
    frame({ face: 'work', legs: [2, 0], squash: -0.2, tail: -1 }, 0, DL.slice(0, 2)),
    frame({ face: 'work', legs: [1, 1], squash: 0.4, tail: 0 }, -1, DL.slice(2)),
    frame({ face: 'work', legs: [0, 2], squash: -0.2, tail: 1 }, 0, DR.slice(0, 2)),
    frame({ face: 'work', legs: [1, 1], squash: 0.4, tail: 0 }, -1, DR.slice(2)),
  ];

  function Sprite(canvas) {
    const ctx = canvas.getContext('2d');
    canvas.width = GW; canvas.height = GH;
    let state = null, i = 0, timer = null;
    const draw = (f) => { ctx.clearRect(0, 0, GW, GH); ctx.drawImage(f, 0, 0); };
    const api = {
      set(s) {
        if (s === state) return;
        state = s; clearInterval(timer); timer = null; i = 0;
        if (s === 'working') { draw(RUN[0]); timer = setInterval(() => draw(RUN[++i % RUN.length]), 83); }
        else draw(IDLE[0]);
      },
      get state() { return state; }
    };
    api.set('idle');
    return api;
  }
  window.PixelCat = { Sprite, GW, GH, frames: { IDLE, RUN }, palettes: PALETTES };
})();
