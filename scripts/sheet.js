// Dev helper: renders animals and their skins into one PNG, one row per skin:
// idle, the 4 working frames, then the first waiting frame (heart eyes).
//   electron scripts/sheet.js [animal,animal...] out.png      (no animal list = every animal in skins.js)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const Skins = require('../src/core/skins');

const args = process.argv.slice(2).filter((a) => !a.startsWith('-') && a !== '.' && !a.endsWith('sheet.js'));
const out = args.pop();
const animals = args.length ? args[0].split(',') : Object.keys(Skins.ANIMALS);

process.on('unhandledRejection', (e) => { console.log('ERR', e && e.message); app.quit(); });
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const rows = [];
  for (const animal of animals) for (const palette of Skins.paletteNames(animal)) {
    const w = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '..', 'src', 'preload', 'pet.js') } });
    try { await w.loadFile(path.join(__dirname, '..', 'src', 'renderer', 'pet', 'index.html'), { query: { animal, palette } }); } catch { await new Promise((r) => setTimeout(r, 800)); }
    for (let k = 0; k < 20 && !(await w.webContents.executeJavaScript('!!window.PixelCat')); k++) await new Promise((r) => setTimeout(r, 100));
    rows.push(await w.webContents.executeJavaScript(`(() => {
      const F = [...PixelCat.frames.IDLE, ...PixelCat.frames.RUN, PixelCat.frames.WAIT[0]];
      const s = 4, c = document.createElement('canvas');
      c.width = F.length * (PixelCat.GW + 4) * s; c.height = PixelCat.GH * s;
      const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      F.forEach((f, i) => x.drawImage(f, i * (PixelCat.GW + 4) * s, 0, PixelCat.GW * s, PixelCat.GH * s));
      return c.toDataURL();
    })()`));
    w.destroy();
  }
  const w = new BrowserWindow({ show: false });
  await w.loadURL('about:blank');
  const data = await w.webContents.executeJavaScript(`(async () => {
    const rows = ${JSON.stringify(rows)};
    const imgs = await Promise.all(rows.map((u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; })));
    const c = document.createElement('canvas');
    c.width = imgs[0].width; c.height = imgs.reduce((a, i) => a + i.height + 6, 0);
    const x = c.getContext('2d'); x.fillStyle = '#eee'; x.fillRect(0, 0, c.width, c.height);
    let y = 0; imgs.forEach((i) => { x.drawImage(i, 0, y); y += i.height + 6; });
    return c.toDataURL();
  })()`);
  fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  console.log('wrote', out, rows.length, 'rows');
  app.quit();
});
