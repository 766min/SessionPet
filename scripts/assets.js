// Dev helper: exports skin sprite strips per animal/color and the basket asset, plus preview sheets.
// Run: electron tools\assets.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'assets');
const Skins = require('../src/core/skins');
// every animal and palette from the one skin table
const SETS = Object.fromEntries(Object.entries(Skins.ANIMALS).map(([a, v]) => [a, Object.entries(v.palettes).map(([k, p]) => [k, p.label || k])]));
const TITLE = Object.fromEntries(Object.entries(Skins.ANIMALS).map(([a, v]) => {
  const tools = Object.values(Skins.TOOLS).filter((t) => t.animal === a).map((t) => t.name).join(', ');
  return [a, `${v.emoji} ${v.name}${tools ? ' · ' + tools : ''}`];
}));
const save = (file, url) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64')); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
process.on('unhandledRejection', (e) => { console.log('ERR', e && e.stack); app.quit(); });
app.on('window-all-closed', () => {});

async function page(file, query) {
  const w = new BrowserWindow({ show: false, webPreferences: { preload: path.join(ROOT, 'src', 'preload', 'pet.js') } });
  try { await w.loadFile(file, { query }); } catch { await wait(800); }
  return w;
}

app.whenReady().then(async () => {
  // 1) skins: for each palette, a 1x strip (idle + 4 run) and colors
  const skins = {};
  for (const [animal, pals] of Object.entries(SETS)) for (const [palette] of pals) {
    const w = await page(path.join(ROOT, 'src', 'renderer', 'pet', 'index.html'), { animal, palette });
    for (let k = 0; k < 30 && !(await w.webContents.executeJavaScript('!!window.PixelCat')); k++) await wait(100);
    const r = await w.webContents.executeJavaScript(`(() => {
      const F = [...PixelCat.frames.IDLE, ...PixelCat.frames.RUN], GW = PixelCat.GW, GH = PixelCat.GH;
      const strip = (s) => { const c = document.createElement('canvas'); c.width = F.length * GW * s; c.height = GH * s; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; F.forEach((f, i) => x.drawImage(f, i * GW * s, 0, GW * s, GH * s)); return c.toDataURL(); };
      const p = PixelCat.palettes[PixelCat.animal][${JSON.stringify(palette)}];
      return { s1: strip(1), s4: strip(4), W: p.W || '#fff6ea', P: p.P || '#f4a27c' };
    })()`);
    save(path.join(OUT, 'skins', `${animal}-${palette}.png`), r.s1);
    save(path.join(OUT, 'skins', `${animal}-${palette}@4x.png`), r.s4);
    skins[`${animal}-${palette}`] = r;
    w.destroy();
  }

  // 2) basket variants
  const bw = await page(path.join(__dirname, 'basket.html'));
  for (let k = 0; k < 30 && !(await bw.webContents.executeJavaScript('!!window.PixelBasket')); k++) await wait(100);
  const peekAll = [
    { kind: 'cat', W: '#fff6ea', P: '#f4a27c' },
    { kind: 'hamster', W: skins['hamster-golden'].W, P: skins['hamster-golden'].P },
    { kind: 'rabbit', W: skins['rabbit-white'].W, P: skins['rabbit-white'].P },
  ];
  const peekNew = [
    { kind: 'dog', W: skins['dog-poodle'].W, P: skins['dog-poodle'].P },
    { kind: 'monkey', W: skins['monkey-brown'].W, P: skins['monkey-brown'].P },
    { kind: 'rabbit', W: skins['rabbit-white'].W, P: skins['rabbit-white'].P },
  ];
  const variants = {
    fresh: { peek: peekNew, count: 3, zzz: true },
    empty: {}, one: { peek: peekAll.slice(0, 1), count: 1 }, two: { peek: peekAll.slice(0, 2), count: 2 },
    full: { peek: peekAll, count: 3, zzz: true }, many: { peek: peekAll, count: 12, zzz: true },
  };
  const baskets = {};
  for (const [name, o] of Object.entries(variants)) {
    const r = await bw.webContents.executeJavaScript(`(() => { const o = ${JSON.stringify(o)}; const a = PixelBasket.draw(document.createElement('canvas'), { ...o, scale: 1 }).toDataURL(); const b = PixelBasket.draw(document.createElement('canvas'), { ...o, scale: 4 }).toDataURL(); return [a, b]; })()`);
    save(path.join(OUT, 'basket', `basket-${name}.png`), r[0]);
    save(path.join(OUT, 'basket', `basket-${name}@4x.png`), r[1]);
    baskets[name] = r[1];
  }

  // 3) preview sheets
  const sheet = async (js) => bw.webContents.executeJavaScript(js);
  const skinSheet = await sheet(`(async () => {
    const SETS = ${JSON.stringify(SETS)}, TITLE = ${JSON.stringify(TITLE)}, skins = ${JSON.stringify(Object.fromEntries(Object.entries(skins).map(([k, v]) => [k, v.s4])))};
    const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; });
    const S = 4, FW = 26 * S, FH = 32 * S, cellW = FW * 2 + 40, cellH = FH + 50, pad = 30, head = 44;
    const cols = 6, rows = Object.keys(SETS).length;
    const c = document.createElement('canvas'); c.width = pad * 2 + cols * cellW; c.height = pad + rows * (cellH + head) + 10;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    x.fillStyle = '#fbf4ea'; x.fillRect(0, 0, c.width, c.height);
    let y = pad;
    for (const [animal, pals] of Object.entries(SETS)) {
      x.fillStyle = '#4a3030'; x.font = '600 22px "Segoe UI", "Malgun Gothic"'; x.fillText(TITLE[animal], pad, y + 26);
      y += head;
      for (let i = 0; i < pals.length; i++) {
        const [pal, label] = pals[i], img = await load(skins[animal + '-' + pal]), cx = pad + i * cellW;
        x.fillStyle = '#f3e7d6'; x.beginPath(); x.roundRect(cx + 4, y, cellW - 12, cellH - 6, 12); x.fill();
        x.drawImage(img, 0, 0, FW, FH, cx + 14, y + 4, FW, FH);
        x.drawImage(img, FW * 2, 0, FW, FH, cx + 14 + FW + 8, y + 4, FW, FH);
        x.fillStyle = '#6e5d57'; x.font = '600 17px "Segoe UI", "Malgun Gothic"';
        x.fillText(label + ' · ' + pal, cx + 16, y + FH + 30);
      }
      y += cellH;
    }
    x.fillStyle = '#9a8a80'; x.font = '14px "Segoe UI", "Malgun Gothic"';
    return c.toDataURL();
  })()`);
  save(path.join(ROOT, 'shots', 'skins-sheet.png'), skinSheet);

  const basketSheet = await sheet(`(async () => {
    const B = ${JSON.stringify(baskets)};
    const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; });
    const L = { fresh: '새 동물', empty: '빈 바구니', one: '1마리', two: '2마리', full: '3마리 + 💤', many: '12마리' };
    const S = 1.5, size = 32 * 4 * S, sizeH = 28 * 4 * S, gap = 36, pad = 30, names = Object.keys(B);
    const c = document.createElement('canvas'); c.width = pad * 2 + names.length * (size + gap); c.height = (size + 70) * 2 + pad;
    const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    const bgs = [['#fbf4ea', '#6e5d57'], ['#2b2a33', '#e9e2da']];
    for (let r = 0; r < 2; r++) {
      const y0 = r * (size + 70);
      x.fillStyle = bgs[r][0]; x.fillRect(0, y0, c.width, size + 70 + (r ? pad : 0));
      for (let i = 0; i < names.length; i++) {
        const img = await load(B[names[i]]), cx = pad + i * (size + gap);
        x.drawImage(img, cx, y0 + 20 + (size - sizeH), size, sizeH);
        x.fillStyle = bgs[r][1]; x.font = '600 18px "Segoe UI", "Malgun Gothic"'; x.fillText(L[names[i]], cx + 10, y0 + size + 52);
      }
    }
    return c.toDataURL();
  })()`);
  save(path.join(ROOT, 'shots', 'basket-sheet.png'), basketSheet);
  console.log('done');
  app.quit();
});
