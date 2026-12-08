// Pixel pets on a 26 x 32 grid: cat, hamster, chick, dog, monkey, rabbit, quokka, capybara, squirrel
// (which tool wears which: skins.js). Same round mochi body for all, so they look like one set.
// Idle: sits still with closed eyes. Working: each animal has its own motion (motions() below):
// the cat runs in place and glares (approved design), the monkey runs with its arms up ("우끼끼"),
// the rabbit hops in place, the hamster nibbles a sunflower seed, the chick flaps and hops,
// the dog stands panting and wags its tail, the quokka sways and claps with a big smile,
// the capybara nods and chews slowly, the squirrel looks around and flicks its tail.
(function () {
  const GW = 26, GH = 32, HEAD = 5;
  const q = new URLSearchParams(location.search);
  const ANIMAL = window.Skins.ANIMALS[q.get('animal')] ? q.get('animal') : 'cat';

  const C = {
    K: '#4a3030', W: '#fff6ea', S: '#f3dfca', P: '#f4a27c', p: '#d9805c',
    E: '#f7b7b4', B: '#f9b0a8', k: '#2e1f1f', w: '#ffffff', R: '#e64b3c',
    D: '#6fb6ee', d: '#cfe8fb', H: '#ffffff', u: 'rgba(150,125,115,0.85)', U: 'rgba(150,125,115,0.5)',
    O: '#f39a3a', o: '#d6782a', G: '#6cc46a', g: '#3f9a4a', Z: '#5b4a3e', z: '#efe2c6',
    T: '#ff7f96', t: '#e0566f',
    A: '#fffaf0', a: '#d9cdb8',                 // eggshell, towel
    N: '#c98a4e', n: '#7a5232'                  // acorn nut and cap
  };
  // skin colors come from the one shared table in skins.js
  const PALETTES = Object.fromEntries(Object.entries(window.Skins.ANIMALS).map(([a, v]) => [a, v.palettes]));
  Object.assign(C, window.Skins.colors(ANIMAL, q.get('palette')));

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
  const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

  // legs: [left, right] leg length in rows (0 = tucked, 1 = standing, 2 = stretched); wing: 0 down, 1 up
  // f: run frame 0-3 (dog tongue length, monkey raised arm)
  // ears: how far the rabbit ears stretch up (negative = folded back while crouching)
  function pixels({ squash = 0, face = 'idle', tail = 0, legs = [1, 1], wing = 0, f = 0, ears = 0 }) {
    const H = 27;
    const g = Array.from({ length: H }, () => Array(GW).fill(''));
    const rx = 10.2 + squash * 0.9, ry = 7.2 - squash * 0.8;
    const cx = 11.5, cy = 22 - ry, top = cy - ry;
    // fluffy dogs and chicks: scalloped outline and a top-knot puff
    const fluffy = (ANIMAL === 'dog' || ANIMAL === 'chick') && C.pattern === 'fluffy';
    const wavy = (dx, dy, n, amp) => 1 + amp * Math.cos(Math.atan2(dy, dx) * n);
    const body = (x, y) => {
      const dx = (x - cx) / rx, dy = (y - cy) / ry;
      const v = Math.pow(Math.abs(dx), 2.15) + Math.pow(Math.abs(dy), 2.15);
      if (!fluffy) return v <= 1;
      const px = x - cx, py = y - (top + 0.8);
      return v <= wavy(dx, dy, 14, 0.12) || Math.hypot(px, py) <= 3.3 * wavy(px, py, 7, 0.14);
    };
    // ears
    const earL = [[2.6, top + 2.6], [4.6, top - 4.3], [9.2, top + 0.6]];
    const earR = [[13.8, top + 0.6], [18.4, top - 4.3], [20.4, top + 2.6]];
    const inL = shrink(earL, 0.42), inR = shrink(earR, 0.42);
    const hEarL = [5.2, top + 0.4], hEarR = [17.8, top + 0.4];
    // cat tail
    const tailPts = [];
    if (ANIMAL === 'cat' || ANIMAL === 'monkey') for (let t = 0; t <= 1.0001; t += 0.05) {
      const u = 1 - t;
      tailPts.push([u * u * 19.8 + 2 * u * t * 25.8 + t * t * (23.2 + tail), u * u * 20.2 + 2 * u * t * 19.5 + t * t * (11.5 + Math.abs(tail)), t]);
    }
    const tailAt = (x, y) => { for (const [tx, ty, t] of tailPts) if ((x - tx) ** 2 + (y - ty) ** 2 <= 1.25) return t; return -1; };
    // chick wings: small ovals on both sides
    const wy = cy + 1.2 - wing * 2.2;
    const wingAt = (x, y) => (((x - 0.9) / 1.5) ** 2 + ((y - wy) / 2.4) ** 2 <= 1) || (((x - 22.1) / 1.5) ** 2 + ((y - wy) / 2.4) ** 2 <= 1);

    // dog: floppy ears hanging over the sides of the head; monkey: round ears on the sides
    // smooth ears: a teardrop from the top of the head that hangs down beside the face, narrow at the root
    // and round at the tip; the tips lift a little on every other run frame
    const flap = f % 2 ? 0.7 : 0;
    const dogEar = (x, y) => [1, -1].some((side) => {
      if (!fluffy) {
        const ax = side > 0 ? 4.6 : 2 * cx - 4.6, bx = side > 0 ? 2.5 : 2 * cx - 2.5;
        const ay = top + 0.4, by = top + 6.2 - flap;
        const vx = bx - ax, vy = by - ay;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
        return Math.hypot(x - (ax + vx * t), y - (ay + vy * t)) <= 1.3 + 0.6 * t;
      }
      const ex = side > 0 ? 3.2 : 2 * cx - 3.2;
      const dx = (x - ex) / 2.7, dy = (y - (top + 4.2)) / 5;
      return dx * dx + dy * dy <= wavy(dx, dy, 8, 0.22);       // long curly ears
    });
    const mEarL = [2.7, cy - 0.8], mEarR = [2 * cx - 2.7, cy - 0.8];
    // dog tail: a short stub on the right that wags with the run (a pom-pom for fluffy dogs)
    const dogTail = (x, y) => fluffy ? inCircle(x, y, cx + rx + 1.3, cy - 2.4 + tail, 2.1)
      : x > cx + rx - 0.6 && x < cx + rx + 3.4 && Math.abs(y - (cy - 1.5 + tail)) < 1.1;
    // rabbit: two long upright ears; while running they take turns hopping up
    const rabEars = [[cx - 3.6, top - 2.4 - ears], [cx + 3.6, top - 2.4 - ears]];
    const rabEar = (x, y, inner) => rabEars.some(([ex, ey]) => inner
      ? ((x - ex) / 0.8) ** 2 + ((y - ey - 0.6) / 2.7) ** 2 <= 1
      : ((x - ex) / 1.9) ** 2 + ((y - ey) / 3.9) ** 2 <= 1);
    // quokka: round ears on top; capybara: tiny ears; squirrel: small pointed ears
    const qEars = [[5.4, top + 0.6], [2 * cx - 5.4, top + 0.6]];
    const cEars = [[4.6, top + 1.2], [2 * cx - 4.6, top + 1.2]];
    const sEarL = [[4.2, top + 1.8], [5.6, top - 3.2], [8.6, top + 0.4]];
    const sEarR = sEarL.map(([x, y]) => [2 * cx - x, y]);
    const sInL = shrink(sEarL, 0.4), sInR = shrink(sEarR, 0.4);
    // squirrel tail: a thick curve behind the right side that curls up over the head; tail moves its tip
    const sTail = [];
    if (ANIMAL === 'squirrel') for (let t = 0; t <= 1.0001; t += 0.05) {
      const u = 1 - t;
      sTail.push([u * u * 19 + 2 * u * t * 25.5 + t * t * (21.5 + tail * 0.8), u * u * 21 + 2 * u * t * 15 + t * t * 3.2, 1.4 + 1.3 * t]);
    }
    const sTailAt = (x, y) => {
      let best = Infinity;
      for (const [tx, ty, r] of sTail) best = Math.min(best, Math.hypot(x - tx, y - ty) / r);
      return best <= 1 ? (best < 0.45 ? 'tail1' : 'tail0') : '';
    };
    // chick eggshell: half a shell over the top of the head with a zigzag edge
    const shellAt = (x, y) => ((x - cx) / 7.8) ** 2 + ((y - (top + 1.2)) / 4.4) ** 2 <= 1
      && y < top + 2.4 + (Math.floor(x) % 2 ? 1 : 0);

    const kind = Array.from({ length: H }, () => Array(GW).fill(''));
    for (let y = 0; y < H; y++) for (let x = 0; x < GW; x++) {
      const X = x + 0.5, Y = y + 0.5;
      if (ANIMAL === 'dog' && dogEar(X, Y)) kind[y][x] = 'earD';
      else if (ANIMAL === 'chick' && C.pattern === 'shell' && shellAt(X, Y)) kind[y][x] = 'shell';
      // monkey ears sit over the sides of the head: a coat ring around a peach middle
      else if (ANIMAL === 'monkey' && (inCircle(X, Y, ...mEarL, 2.3) || inCircle(X, Y, ...mEarR, 2.3)))
        kind[y][x] = (inCircle(X, Y, ...mEarL, 1.3) || inCircle(X, Y, ...mEarR, 1.3)) ? 'earM' : 'earMo';
      else if (body(X, Y)) kind[y][x] = 'body';
      else if (ANIMAL === 'dog' && dogTail(X, Y)) kind[y][x] = 'tail0';
      else if (ANIMAL === 'rabbit' && rabEar(X, Y)) kind[y][x] = rabEar(X, Y, true) ? 'earIn' : 'earB';
      else if (ANIMAL === 'cat' && inTri(X, Y, ...earL)) kind[y][x] = inTri(X, Y, ...inL) ? 'earIn' : 'earL';
      else if (ANIMAL === 'cat' && inTri(X, Y, ...earR)) kind[y][x] = inTri(X, Y, ...inR) ? 'earIn' : 'earR';
      else if (ANIMAL === 'hamster' && (inCircle(X, Y, ...hEarL, 2.4) || inCircle(X, Y, ...hEarR, 2.4)))
        kind[y][x] = (inCircle(X, Y, ...hEarL, 1.2) || inCircle(X, Y, ...hEarR, 1.2)) ? 'earIn' : 'earR';
      else if (ANIMAL === 'chick' && wingAt(X, Y)) kind[y][x] = 'wing';
      else if (ANIMAL === 'cat') { const t = tailAt(X, Y); if (t >= 0) kind[y][x] = 'tail' + (Math.floor(t * 6) % 2); }
      else if (ANIMAL === 'monkey' && tailAt(X, Y) >= 0) kind[y][x] = 'tail0';
      else if (ANIMAL === 'quokka' && qEars.some(([ex, ey]) => inCircle(X, Y, ex, ey, 2.3)))
        kind[y][x] = qEars.some(([ex, ey]) => inCircle(X, Y, ex, ey + 0.3, 1.2)) ? 'earIn' : 'earR';
      else if (ANIMAL === 'capybara' && cEars.some(([ex, ey]) => inCircle(X, Y, ex, ey, 1.6))) kind[y][x] = 'earR';
      else if (ANIMAL === 'squirrel' && (inTri(X, Y, ...sEarL) || inTri(X, Y, ...sEarR)))
        kind[y][x] = inTri(X, Y, ...sInL) || inTri(X, Y, ...sInR) ? 'earIn' : 'earR';
      else if (ANIMAL === 'squirrel') kind[y][x] = sTailAt(X, Y);
    }
    const filled = (x, y) => y >= 0 && y < H && x >= 0 && x < GW && kind[y][x] !== '';
    const isTail = (x, y) => filled(x, y) && kind[y][x].startsWith('tail');
    for (let y = 0; y < H; y++) for (let x = 0; x < GW; x++) {
      const k = kind[y][x], X = x + 0.5, Y = y + 0.5;
      if (!k) { if (filled(x + 1, y) || filled(x - 1, y) || filled(x, y + 1) || filled(x, y - 1)) g[y][x] = 'K'; continue; }
      const shade = (Y - cy) / ry > 0.62;
      if (k.startsWith('tail')) {
        const touchesBody = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => filled(x + dx, y + dy) && !isTail(x + dx, y + dy));
        g[y][x] = touchesBody ? 'K' : (k === 'tail1' ? 'p' : 'P');
      } else if (k === 'earL') g[y][x] = C.pattern === 'tuxedo' || C.pattern === 'tabby' ? 'P' : 'W';
      else if (k === 'earR') g[y][x] = 'P';
      else if (k === 'earIn') g[y][x] = 'E';
      else if (k === 'earM') g[y][x] = 'W';
      else if (k === 'earMo') g[y][x] = 'P';
      // rabbit ears: dark for dutch and spotted rabbits, one colored ear for the patched one
      else if (k === 'earB') g[y][x] = C.pattern === 'dutch' || C.pattern === 'spot' || (C.pattern === 'patch' && X < cx) ? 'P' : 'W';
      else if (k === 'earD') g[y][x] = C.pattern === 'spot' ? 'P' : 'p';
      else if (k === 'wing') g[y][x] = 'P';
      else if (k === 'shell') g[y][x] = 'A';
      else if (ANIMAL === 'dog' && C.pattern === 'spot') {
        // dalmatian: white coat with round dark spots, kept off the eyes and mouth
        const spot = [[5, 1.8, 1.4], [16.8, 1.2, 1.6], [11.8, 0.4, 0.9], [2.6, 7.2, 1.2], [20.2, 6, 1.3], [5, 11.6, 1.1], [18.2, 11, 1.2], [14.8, 12.6, 0.9]]
          .some(([sx, sy, r]) => inCircle(X, Y, sx, top + sy, r));
        g[y][x] = spot ? 'P' : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'dog' && C.pattern === 'patch') {
        // 바둑이: white coat, a color patch over one eye and one on the back of the head
        const patch = inCircle(X, Y, cx - 4.4, cy - 1.3, 2.8) || ((X - 17) / 4.6) ** 2 + ((Y - (top + 1.2)) / 3.4) ** 2 < 1;
        g[y][x] = patch ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'dog') {
        // coat with a white muzzle and chest; fluffy coats get little curls
        const bib = ((X - cx) / (fluffy ? 4.2 : 4.8)) ** 2 + ((Y - (cy + 2.6)) / (fluffy ? 3.8 : 4.2)) ** 2 < 1;
        const curl = fluffy && y % 3 === 0 && (x + y) % 4 === 0;
        g[y][x] = bib ? (shade ? 'S' : 'W') : (curl || shade ? 'p' : 'P');
      } else if (ANIMAL === 'monkey') {
        // big peach heart-shaped face: two round eye areas over a wide muzzle
        const face = inCircle(X, Y, cx - 2.9, cy - 0.6, 3.5) || inCircle(X, Y, cx + 2.9, cy - 0.6, 3.5)
          || ((X - cx) / 6.2) ** 2 + ((Y - (cy + 2.7)) / 3.3) ** 2 < 1;
        g[y][x] = face ? (shade ? 'S' : 'W') : (shade ? 'p' : 'P');
      } else if (ANIMAL === 'rabbit' && C.pattern === 'dutch') {
        // dutch rabbit: dark hood over the eyes with a white blaze, white face and body
        const hood = ((X - cx) / (rx * 1.05)) ** 2 + ((Y - (top - 0.5)) / (ry * 1.0)) ** 2 < 1;
        const mask = ((X - cx) / 6.2) ** 2 + ((Y - (cy + 2.2)) / 4.2) ** 2 < 1;
        g[y][x] = hood && !mask && Math.abs(X - cx) > 1.2 ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'rabbit' && C.pattern === 'spot') {
        // spotted rabbit: white coat, small dark spots on the head and sides, kept off the face
        const spot = [[5.6, 2.2, 1.9], [17.4, 2, 2.1], [11.5, 0.6, 1.2], [2.2, 8, 1.6], [20.8, 7.4, 1.7], [4.6, 12, 1.3], [18.6, 11.8, 1.4]]
          .some(([sx, sy, r]) => inCircle(X, Y, sx, top + sy, r));
        g[y][x] = spot ? 'P' : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'rabbit' && C.pattern === 'patch') {
        // patched rabbit: white coat, a soft color patch around one eye and one on the other side of the head
        const patch = inCircle(X, Y, cx - 4.4, cy - 1.3, 2.9) || ((X - 16.6) / 4.2) ** 2 + ((Y - (top + 1.2)) / 3) ** 2 < 1
          || inCircle(X, Y, cx + 7.6, cy + 2.6, 1.6);
        g[y][x] = patch ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'cat' && C.pattern === 'tuxedo') {
        // dark coat, white muzzle and chest
        const bib = ((X - cx) / 5.2) ** 2 + ((Y - (cy + 2.2)) / 4.4) ** 2 < 1;
        g[y][x] = bib ? (shade ? 'S' : 'W') : (shade ? 'p' : 'P');
      } else if (ANIMAL === 'cat' && C.pattern === 'tabby') {
        // brown coat, cream muzzle, forehead "M" stripes and side stripes
        const muzzle = ((X - cx) / 4.4) ** 2 + ((Y - (cy + 2.4)) / 3.6) ** 2 < 1;
        const forehead = [8, 11, 14].includes(x) && Y < top + 3.2;
        const side = (X < cx - 6.5 || X > cx + 6.5) && y % 3 === 0;
        g[y][x] = muzzle ? 'W' : (forehead || side) ? 'p' : (shade ? 'S' : 'P');
      } else if (ANIMAL === 'cat') {
        const patch = ((X - 17) / 5.6) ** 2 + ((Y - (top + 1.6)) / 3.9) ** 2 < 1;
        g[y][x] = patch ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'hamster') {
        // colored hood over the head and back, white face and belly
        const hood = ((X - cx) / (rx * 1.05)) ** 2 + ((Y - (top - 0.5)) / (ry * 1.0)) ** 2 < 1;
        const mask = ((X - cx) / 6.2) ** 2 + ((Y - (cy + 1.4)) / 4.6) ** 2 < 1;
        g[y][x] = hood && !mask ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'squirrel') {
        // hood like the hamster; chipmunks add a dark crown stripe and dark-light bands down the sides
        const hood = ((X - cx) / (rx * 1.05)) ** 2 + ((Y - (top - 0.5)) / (ry * 1.0)) ** 2 < 1;
        const mask = ((X - cx) / 6.4) ** 2 + ((Y - (cy + 1.6)) / 4.8) ** 2 < 1;
        const coat = hood && !mask;
        const band = C.pattern === 'stripe' && Y > top + 3 && Y < cy + 4 && (x === 2 || x === 21 ? 'p' : x === 3 || x === 20 ? 'W' : '');
        const crown = C.pattern === 'stripe' && (x === 11 || x === 12) && Y < top + 3.6;
        g[y][x] = crown ? 'p' : band || (coat ? (shade ? 'p' : 'P') : (shade ? 'S' : 'W'));
      } else if (ANIMAL === 'quokka') {
        // brown coat with a light face around the eyes and the smile
        const face = ((X - cx) / 7.4) ** 2 + ((Y - (cy + 1.6)) / 5.2) ** 2 < 1;
        g[y][x] = face ? (shade ? 'S' : 'W') : (shade ? 'p' : 'P');
      } else if (ANIMAL === 'capybara') {
        // one calm coat and a big blunt muzzle
        const muzzle = Math.abs((X - cx) / 4.2) ** 2.6 + Math.abs((Y - (cy + 3)) / 3.2) ** 2.6 < 1;
        g[y][x] = muzzle ? 'p' : (shade ? 'S' : 'W');
      } else if (ANIMAL === 'chick' && C.pattern === 'quail') {
        // quail chick: brown crown stripes and a stripe behind each eye
        const crown = ((x === 11 || x === 12) && Y < top + 3.6) || ((x === 7 || x === 16) && Y < top + 2.6);
        const eyeLine = y === Math.round(cy) - 1 && (x <= 4 || x >= 19);
        g[y][x] = crown ? 'p' : eyeLine ? 'P' : (shade ? 'S' : 'W');
      } else {
        g[y][x] = shade ? 'S' : 'W';
      }
    }
    // wing outline separates the wing from the body
    // (and the eggshell edge from the head)
    if (ANIMAL === 'chick') for (let y = 0; y < H; y++) for (let x = 0; x < GW; x++) {
      const touchesBody = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => filled(x + dx, y + dy) && kind[y + dy][x + dx] === 'body');
      if (kind[y][x] === 'wing' && touchesBody) g[y][x] = 'p';
      else if (kind[y][x] === 'shell' && touchesBody) g[y][x] = 'a';
    }
    // monkey and dog ear outline separates the ear from the head
    if (ANIMAL === 'monkey' || ANIMAL === 'dog') for (let y = 0; y < H; y++) for (let x = 0; x < GW; x++) {
      if ((kind[y][x] === 'earMo' || kind[y][x] === 'earD') && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => filled(x + dx, y + dy) && kind[y + dy][x + dx] === 'body')) g[y][x] = 'K';
    }
    let by = 0; for (let y = 0; y < H; y++) if (kind[y].includes('body')) by = y;
    const legColor = ANIMAL === 'chick' ? 'O' : ANIMAL === 'monkey' ? 'P' : 'W';
    [[5, 6, 7], [15, 16, 17]].forEach((xs, i) => {
      const len = legs[i];
      if (len === 0) { xs.forEach((x) => { g[by + 1][x] = 'K'; }); return; }
      for (let r = 1; r <= len; r++) xs.forEach((x) => { g[by + r][x] = legColor; });
      xs.forEach((x) => { g[by + len + 1][x] = 'K'; });
      for (let r = 0; r <= len; r++) { g[by + r][xs[0] - 1] = 'K'; g[by + r][xs[2] + 1] = 'K'; }
    });
    const sy = Math.round(top + 2);
    if (g[sy] && (g[sy][5] === 'W' || g[sy][5] === 'P')) g[sy][5] = 'H';

    const oy = Math.round(cy) - 15;
    const base = face === 'wait' ? g.map((row) => row.slice()) : null; // the face before eyes are drawn
    const dark = new Set(C.dark || []);
    const put = (list, c) => list.forEach(([x, y]) => {
      const Y = y + oy;
      if (g[Y] && g[Y][x] !== undefined) g[Y][x] = c === 'k' && dark.has(g[Y][x]) ? 'Y' : c;
    });
    // on the chick's head: a sprout, a red comb (white chick); the eggshell and the fluffy tuft are part of the shape
    if (ANIMAL === 'chick' && C.pattern === 'comb') {
      const t = Math.round(top) - oy;
      put([[9, t - 1], [10, t - 1], [11, t - 1], [12, t - 1], [13, t - 1], [9, t - 2], [11, t - 2], [13, t - 2]], 'R');
      put([[8, t - 1], [14, t - 1], [8, t - 2], [10, t - 2], [12, t - 2], [14, t - 2], [9, t - 3], [11, t - 3], [13, t - 3]], 'K');
    } else if (ANIMAL === 'chick' && C.pattern !== 'shell' && C.pattern !== 'fluffy') {
      const t = Math.round(top) - oy;
      put([[11, t - 1], [11, t - 2]], 'g');
      put([[9, t - 3], [10, t - 3], [10, t - 4], [8, t - 4]], 'G');
      put([[12, t - 3], [13, t - 3], [13, t - 4], [14, t - 4]], 'G');
    }
    const working = face !== 'idle';
    if (ANIMAL === 'cat') {
      put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
      if (!working) {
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
    } else if (ANIMAL === 'hamster') {
      if (!working) {
        put([[3, 16], [4, 16], [18, 16], [19, 16]], 'B');
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[11, 15]], 'E'); put([[10, 16], [11, 17], [12, 16]], 'k');
      } else {
        // eating a sunflower seed: pink paws lift the seed to the mouth and lower it again,
        // the mouth chews and the cheeks puff up a little more on every bite
        const bite = f % 2 === 1, sy = bite ? 16 : 18;
        put([[6, 13], [7, 13], [6, 14], [7, 14], [15, 13], [16, 13], [15, 14], [16, 14]], 'k');
        put([[6, 13], [15, 13]], 'w');
        put([[2, 15], [3, 15], [4, 15], [2, 16], [3, 16], [4, 16], [18, 15], [19, 15], [20, 15], [18, 16], [19, 16], [20, 16]], 'B');
        if (bite) put([[1, 15], [1, 16], [2, 17], [3, 17], [21, 15], [21, 16], [20, 17], [19, 17]], 'B');
        put([[11, 15]], 'E');
        if (!bite) put([[10, 16], [11, 17], [12, 16]], 'k');                       // mouth (hidden behind the seed on a bite)
        put([[10, sy], [11, sy], [12, sy], [10, sy + 1], [11, sy + 1], [12, sy + 1], [10, sy + 2], [11, sy + 2], [12, sy + 2], [11, sy + 3]], 'Z');
        put([[11, sy], [11, sy + 1]], 'z');
        put([[10, sy + 3], [12, sy + 3], [11, sy + 4]], 'K');
        put([[8, sy + 1], [9, sy + 1], [9, sy + 2], [13, sy + 1], [14, sy + 1], [13, sy + 2]], 'E');  // paws
        put([[7, sy + 1], [8, sy + 2], [9, sy + 3], [15, sy + 1], [14, sy + 2], [13, sy + 3], [8, sy], [9, sy], [13, sy], [14, sy]], 'K');
      }
    } else if (ANIMAL === 'dog') {
      put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
      put([[10, 15], [11, 15], [12, 15], [11, 16]], 'k');            // nose
      if (!working) {
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[10, 17], [12, 17]], 'k');
      } else {
        // happy round eyes, open mouth, tongue out that bounces with each step
        put([[6, 13], [7, 13], [6, 14], [7, 14], [15, 13], [16, 13], [15, 14], [16, 14]], 'k');
        put([[6, 13], [15, 13]], 'w');
        put([[9, 17], [13, 17]], 'k');
        put([[10, 17], [11, 17], [12, 17], [10, 18], [11, 18], [12, 18]], 'T');
        put(f % 2 ? [[10, 19], [11, 19], [12, 19], [11, 20]] : [[11, 19]], 'T');
        put([[11, 18]], 't');
      }
    } else if (ANIMAL === 'monkey') {
      // a little curl of hair on top
      const t = Math.round(top) - oy;
      put([[11, t - 1], [12, t - 1], [12, t - 2]], 'P');
      put([[10, t - 1], [11, t - 2], [12, t - 3], [13, t - 2], [13, t - 1]], 'K');
      put([[5, 16], [6, 16], [16, 16], [17, 16]], 'B');
      put([[10, 16], [12, 16]], 'p');                                  // nostrils
      if (!working) {
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[10, 18], [11, 19], [12, 18]], 'k');
      } else {
        // "우끼끼": round sparkly eyes and a round open mouth
        put([[6, 13], [7, 13], [6, 14], [7, 14], [15, 13], [16, 13], [15, 14], [16, 14]], 'k');
        put([[6, 13], [15, 13]], 'w');
        put([[10, 17], [11, 17], [12, 17], [9, 18], [13, 18], [10, 19], [11, 19], [12, 19]], 'k');
        put([[10, 18], [11, 18], [12, 18]], 'T');
      }
    } else if (ANIMAL === 'rabbit') {
      put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
      put([[11, 15]], 'E');                                            // nose
      if (!working) {
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[11, 16], [10, 17], [12, 17]], 'k');
      } else {
        // round eyes, twitching nose, little front teeth
        put([[6, 13], [7, 13], [6, 14], [7, 14], [15, 13], [16, 13], [15, 14], [16, 14]], 'k');
        put([[6, 13], [15, 13]], 'w');
        if (f % 2) put([[10, 15], [12, 15]], 'E');
        put([[11, 16], [10, 17], [12, 17], [10, 18], [12, 18], [11, 19]], 'k');
        put([[11, 17], [11, 18]], 'w');
      }
    } else if (ANIMAL === 'quokka') {
      // the happiest animal: a dark nose and a big smile, "^^" eyes and an open grin while working,
      // little paws that clap in front of the chest on every other frame
      put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
      put([[10, 15], [11, 15], [12, 15], [11, 16]], 'k');
      if (!working) {
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[8, 17], [9, 18], [10, 18], [12, 18], [13, 18], [14, 17]], 'k');
      } else {
        put([[6, 14], [7, 13], [8, 14], [14, 14], [15, 13], [16, 14]], 'k');
        put([[8, 17], [9, 17], [10, 17], [11, 17], [12, 17], [13, 17], [14, 17], [8, 18], [14, 18], [9, 19], [10, 19], [11, 19], [12, 19], [13, 19]], 'k');
        put([[9, 18], [10, 18], [11, 18], [12, 18], [13, 18]], 'T');
        const clap = f % 2 === 1, py = clap ? 20 : 19;
        (clap ? [9, 12] : [4, 17]).forEach((x) => {
          put([[x, py], [x + 1, py], [x, py + 1], [x + 1, py + 1]], 'P');
          put([[x - 1, py], [x - 1, py + 1], [x + 2, py], [x + 2, py + 1], [x, py - 1], [x + 1, py - 1], [x, py + 2], [x + 1, py + 2]], 'K');
        });
      }
    } else if (ANIMAL === 'capybara') {
      // small eyes high on the sides, heavy lids while working: calm, never in a hurry; chews slowly
      put([[4, 15], [5, 15], [18, 15], [19, 15]], 'B');
      put([[9, 16], [13, 16]], 'k');                                  // nostrils
      if (!working) {
        put([[5, 13], [6, 13], [7, 13], [16, 13], [17, 13], [18, 13]], 'k');
        put([[10, 19], [11, 19], [12, 19]], 'k');
      } else {
        put([[5, 12], [6, 12], [7, 12], [16, 12], [17, 12], [18, 12]], 'p');  // lids
        put([[6, 13], [7, 13], [6, 14], [7, 14], [16, 13], [17, 13], [16, 14], [17, 14]], 'k');
        put([[6, 14], [16, 14]], 'w');
        put(f % 2 ? [[10, 19], [11, 19], [12, 19]] : [[10, 19], [11, 20], [12, 19]], 'k');
      }
    } else if (ANIMAL === 'squirrel') {
      put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
      // flying squirrel: dark rings round the eyes; chipmunk: a dark stripe over each eye
      if (C.pattern === 'flying') put([[5, 12], [6, 12], [7, 12], [8, 12], [5, 13], [8, 13], [5, 14], [8, 14], [5, 15], [6, 15], [7, 15], [8, 15],
        [14, 12], [15, 12], [16, 12], [17, 12], [14, 13], [17, 13], [14, 14], [17, 14], [14, 15], [15, 15], [16, 15], [17, 15]], 'p');
      if (C.pattern === 'stripe') put([[3, 12], [4, 12], [5, 12], [6, 12], [7, 12], [15, 12], [16, 12], [17, 12], [18, 12], [19, 12]], 'p');
      if (C.pattern === 'tuft') {                                      // dark tufts on the ear tips
        const t = Math.round(top) - oy;
        put([[5, t - 4], [5, t - 5], [6, t - 5], [17, t - 4], [17, t - 5], [16, t - 5]], 'p');
      }
      put([[11, 15]], 'E');                                            // nose
      if (!working) {
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[11, 16], [10, 17], [12, 17]], 'k');
      } else {
        // looks left, ahead, right, ahead; holds an acorn
        const lx = f === 0 ? -1 : f === 2 ? 1 : 0;
        put([[6 + lx, 13], [7 + lx, 13], [6 + lx, 14], [7 + lx, 14], [15 + lx, 13], [16 + lx, 13], [15 + lx, 14], [16 + lx, 14]], 'k');
        put([[6 + lx, 13], [15 + lx, 13]], 'w');
        put([[11, 16], [10, 17], [12, 17]], 'k');
        put([[10, 19], [11, 19], [12, 19], [10, 20], [11, 20], [12, 20], [11, 21]], 'N');
        put([[9, 18], [10, 18], [11, 18], [12, 18], [13, 18]], 'n');
        put([[11, 17]], 'n');
        put([[8, 19], [9, 19], [13, 19], [14, 19]], 'E');               // paws
        put([[9, 20], [13, 20], [10, 21], [12, 21], [11, 22]], 'K');
      }
    } else {
      put([[4, 16], [5, 16], [17, 16], [18, 16]], 'B');
      if (!working) {
        put([[6, 14], [7, 14], [8, 14], [14, 14], [15, 14], [16, 14]], 'k');
        put([[10, 16], [11, 16], [12, 16], [11, 17]], 'O');
      } else {
        put([[6, 13], [7, 13], [6, 14], [7, 14], [15, 13], [16, 13], [15, 14], [16, 14]], 'k');
        put([[6, 13], [15, 13]], 'w');
        put([[5, 11], [6, 12], [17, 11], [16, 12]], 'k');           // determined brows
        put([[10, 16], [11, 16], [12, 16]], 'O'); put([[10, 17], [11, 17], [12, 17]], 'o'); // open beak
      }
    }
    // waiting for the user: same motion, but the eyes turn into hearts that beat (red, pink, red, pink).
    // First wipe the working eyes, brows, the cat's anger mark and sweat, then draw the hearts.
    if (face === 'wait') {
      const wipe = new Set(['k', 'w', 'Y', 'R', 'D', 'd']);
      const zones = [[4, 18, 11, 15], [15, 17, 8, 10], [19, 20, 11, 13]];
      for (const [x0, x1, y0, y1] of zones) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const Y = y + oy;
        if (g[Y] && wipe.has(g[Y][x])) g[Y][x] = base[Y][x];
      }
      const heart = (x) => [[x + 1, 12], [x + 3, 12], [x, 13], [x + 1, 13], [x + 2, 13], [x + 3, 13], [x + 4, 13],
        [x + 1, 14], [x + 2, 14], [x + 3, 14], [x + 2, 15]];
      put([...heart(4), ...heart(14)], f % 2 ? 'T' : 'R');
      put([[5, 12], [15, 12]], 'w');                                   // shine
    }
    // things worn on the head (drawn after the hearts so waiting never wipes them), outlined in K
    const sticker = (cells) => {
      const own = new Set(cells.map(([x, y]) => `${x},${y}`));
      cells.forEach(([x, y, c]) => put([[x, y]], c));
      cells.forEach(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => {
        const X = x + dx, row = g[y + dy + oy];
        if (!own.has(`${X},${y + dy}`) && row && row[X] === '') row[X] = 'K';
      }));
    };
    const ht = Math.round(top) - oy;
    if (ANIMAL === 'quokka' && C.pattern === 'flower') {
      sticker([[6, ht - 2, 'O'], [6, ht - 3, 'T'], [5, ht - 2, 'T'], [7, ht - 2, 'T'], [6, ht - 1, 'T']]);
    } else if (ANIMAL === 'capybara' && C.pattern === 'yuzu') {
      // a round yuzu balanced on top, with a leaf
      const yz = [];
      for (let y = ht - 5; y <= ht; y++) for (let x = 9; x <= 14; x++) {
        if (inCircle(x + 0.5, y + 0.5, cx, ht - 1.9, 2.5)) yz.push([x, y, x + y > 10 + ht ? 'o' : 'O']);
      }
      sticker([...yz, [12, ht - 6, 'g'], [13, ht - 6, 'G'], [13, ht - 7, 'G']]);
      put([[10, ht - 3]], 'w');
    } else if (ANIMAL === 'capybara' && C.pattern === 'towel') {
      // a folded hot-spring towel, steam rising on alternate frames
      const towel = [];
      for (let x = 7; x <= 16; x++) towel.push([x, ht - 2, 'A'], [x, ht - 1, x % 3 === 0 ? 'a' : 'A']);
      sticker(towel);
      put(f % 2 ? [[4, ht - 3], [5, ht - 4], [4, ht - 5]] : [[19, ht - 3], [18, ht - 4], [19, ht - 5]], 'u');
    } else if (ANIMAL === 'capybara' && C.pattern === 'bird') {
      // a little blue bird friend sitting on the head, flapping while the capybara works
      sticker([[12, ht - 3, 'D'], [13, ht - 3, 'k'], [14, ht - 3, 'O'], [9, ht - 2, 'D'], [10, ht - 2, 'D'], [11, ht - 2, 'D'],
        [12, ht - 2, 'D'], [13, ht - 2, 'D'], [10, ht - 1, 'D'], [11, ht - 1, 'D'], [12, ht - 1, 'D'],
        ...(working && f % 2 ? [[10, ht - 3, 'd'], [10, ht - 4, 'd']] : [[10, ht - 2, 'd'], [11, ht - 2, 'd']])]);
    }
    // monkey "우끼끼": arms go up above the head, left, both, right, both
    if (ANIMAL === 'monkey' && working) {
      const ys = Math.round(cy) + 1, yt = Math.round(top) - 2;
      const arm = (cols) => {
        for (let y = yt; y <= ys; y++) {
          cols.forEach((x) => { g[y][x] = y === yt ? 'W' : 'P'; });
          [cols[0] - 1, cols[1] + 1].forEach((x) => { if (!g[y][x] || g[y][x] === 'K') g[y][x] = 'K'; });
        }
        cols.forEach((x) => { g[yt - 1][x] = 'K'; });
      };
      if (f !== 2) arm([2, 3]);
      if (f !== 0) arm([20, 21]);
    }
    return g;
  }

  // dx shifts the pet sideways (the quokka sways); the shadow stays put
  function frame(opts, hop, dust, dx = 0) {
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
      ctx.fillRect(x + dx, y + HEAD - hop - 1, 1, 1);
    }
    (dust || []).forEach(([x, y, c]) => { ctx.fillStyle = C[c]; ctx.fillRect(x, GH - 1 - y, 1, 1); });
    return cv;
  }

  const IDLE = [frame({ face: 'idle' }, 0)];
  const DL = [[1, 1, 'u'], [2, 1, 'u'], [0, 2, 'U'], [1, 3, 'U']];
  const DR = [[23, 1, 'u'], [24, 1, 'u'], [25, 2, 'U'], [24, 3, 'U']];
  // Each animal has its own working motion: 4 frames and how long each one shows (ms).
  // The same motion is used while waiting for the user, only with heart eyes (face 'wait').
  const motions = (face) => { const W = { face }; return {
    // cat and monkey: run in place, legs take turns (the monkey throws its arms up on top of it)
    run: [
      [frame({ ...W, legs: [2, 0], squash: -0.2, tail: -1, f: 0 }, 0, DL.slice(0, 2)), 83],
      [frame({ ...W, legs: [1, 1], squash: 0.4, tail: 0, f: 1 }, -1, DL.slice(2)), 83],
      [frame({ ...W, legs: [0, 2], squash: -0.2, tail: 1, f: 2 }, 0, DR.slice(0, 2)), 83],
      [frame({ ...W, legs: [1, 1], squash: 0.4, tail: 0, f: 3 }, -1, DR.slice(2)), 83],
    ],
    // rabbit: hops in place: crouch with ears back, push off, float with ears up, land in a puff of dust
    rabbit: [
      [frame({ ...W, legs: [0, 0], squash: 0.5, ears: -0.6, f: 0 }, -1), 150],
      [frame({ ...W, legs: [2, 2], squash: -0.3, ears: 0.6, f: 1 }, 2), 90],
      [frame({ ...W, legs: [2, 2], squash: -0.2, ears: 0.9, f: 3 }, 3), 150],
      [frame({ ...W, legs: [1, 1], squash: 0.3, ears: -0.2, f: 2 }, 0, [...DL.slice(0, 2), ...DR.slice(0, 2)]), 100],
    ],
    // hamster: sits and nibbles a sunflower seed; the seed goes up to the mouth, crumbs drop
    hamster: [
      [frame({ ...W, f: 0 }, 0), 170],
      [frame({ ...W, squash: 0.15, f: 1 }, 0), 150],
      [frame({ ...W, f: 2 }, 0, [[3, 1, 'Z']]), 170],
      [frame({ ...W, squash: 0.15, f: 3 }, 0, [[20, 2, 'Z'], [3, 1, 'Z']]), 150],
    ],
    // chick: flaps hard and hops, as if trying to take off
    chick: [
      [frame({ ...W, legs: [2, 2], wing: 1, squash: -0.2, f: 0 }, 1), 90],
      [frame({ ...W, legs: [2, 2], wing: 0, f: 1 }, 2), 90],
      [frame({ ...W, legs: [2, 2], wing: 1, squash: -0.2, f: 2 }, 1), 90],
      [frame({ ...W, legs: [1, 1], wing: 0, squash: 0.35, f: 3 }, 0, [...DL.slice(0, 2), ...DR.slice(0, 2)]), 110],
    ],
    // dog: stands panting and wags its tail hard, front paws tapping
    dog: [
      [frame({ ...W, legs: [1, 1], tail: -1.6, f: 0 }, 0), 100],
      [frame({ ...W, legs: [2, 1], squash: 0.25, tail: 0, f: 1 }, -1), 100],
      [frame({ ...W, legs: [1, 1], tail: 1.6, f: 2 }, 0), 100],
      [frame({ ...W, legs: [1, 2], squash: 0.25, tail: 0, f: 3 }, -1), 100],
    ],
    // quokka: sways side to side with a big grin and claps its paws together on every other beat
    quokka: [
      [frame({ ...W, f: 0 }, 0, null, -1), 160],
      [frame({ ...W, squash: 0.2, f: 1 }, 0), 160],
      [frame({ ...W, f: 2 }, 0, null, 1), 160],
      [frame({ ...W, squash: 0.2, f: 3 }, 0), 160],
    ],
    // capybara: a slow nod while chewing, never in a hurry
    capybara: [
      [frame({ ...W, f: 0 }, 0), 300],
      [frame({ ...W, squash: 0.2, f: 1 }, -1), 300],
      [frame({ ...W, f: 2 }, 0), 300],
      [frame({ ...W, squash: 0.2, f: 3 }, -1), 300],
    ],
    // squirrel: looks left, hops, looks right, hops; the tail flicks to each side
    squirrel: [
      [frame({ ...W, tail: -1, f: 0 }, 0), 220],
      [frame({ ...W, legs: [2, 2], squash: -0.2, tail: 0, f: 1 }, 1), 120],
      [frame({ ...W, tail: 1, f: 2 }, 0), 220],
      [frame({ ...W, legs: [1, 1], squash: 0.3, tail: 0, f: 3 }, 0, [...DL.slice(0, 2), ...DR.slice(0, 2)]), 120],
    ],
  }; };
  const pick = (face) => { const m = motions(face); return m[ANIMAL] || m.run; };
  const motion = pick('work'), waitMotion = pick('wait');
  const RUN = motion.map(([cv]) => cv), MS = motion.map(([, ms]) => ms);
  const WAIT = waitMotion.map(([cv]) => cv);

  function Sprite(canvas) {
    const ctx = canvas.getContext('2d');
    canvas.width = GW; canvas.height = GH;
    let state = null, i = 0, timer = null;
    const draw = (f) => { ctx.clearRect(0, 0, GW, GH); ctx.drawImage(f, 0, 0); };
    const api = {
      set(s) {
        if (s === state) return;
        state = s; clearTimeout(timer); timer = null; i = 0;
        const frames = s === 'waiting' ? WAIT : RUN;
        const next = () => { draw(frames[i]); timer = setTimeout(() => { i = (i + 1) % frames.length; next(); }, MS[i]); };
        if (s === 'working' || s === 'waiting') next();
        else draw(IDLE[0]);
      },
      get state() { return state; }
    };
    api.set('idle');
    return api;
  }
  window.PixelCat = { Sprite, GW, GH, animal: ANIMAL, frames: { IDLE, RUN, WAIT }, palettes: PALETTES };
})();
