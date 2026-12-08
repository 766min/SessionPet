// Dev helper: renders every animal and palette (idle + 4 run frames) into one PNG.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const out = process.argv[process.argv.length - 1];
const sets = { cat: ['apricot', 'gray', 'mint'], hamster: ['golden', 'gray', 'choco', 'cream'], chick: ['yellow', 'peach', 'white', 'lime'] };
process.on('unhandledRejection', (e) => { console.log('ERR', e && e.message); app.quit(); });
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  console.log('start', out);
  const rows = [];
  for (const [animal, pals] of Object.entries(sets)) for (const palette of pals) {
    const w = new BrowserWindow({ show: false, webPreferences: { preload: path.join(__dirname, '..', 'preload.js') } });
    try { await w.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'), { query: { animal, palette } }); } catch (e) { await new Promise((r) => setTimeout(r, 800)); }
    for (let k = 0; k < 20 && !(await w.webContents.executeJavaScript('!!window.PixelCat')); k++) await new Promise((r) => setTimeout(r, 100));
    rows.push(await w.webContents.executeJavaScript(`(() => { const F = [...PixelCat.frames.IDLE, ...PixelCat.frames.RUN]; const s = 4, c = document.createElement('canvas'); c.width = F.length * (PixelCat.GW + 4) * s; c.height = PixelCat.GH * s; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); F.forEach((f, i) => x.drawImage(f, i * (PixelCat.GW + 4) * s, 0, PixelCat.GW * s, PixelCat.GH * s)); return c.toDataURL(); })()`));
    w.destroy();
  }
  const w = new BrowserWindow({ show: false });
  await w.loadURL('about:blank');
  const data = await w.webContents.executeJavaScript(`(async () => { const rows = ${JSON.stringify(rows)}; const imgs = await Promise.all(rows.map((u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; }))); const c = document.createElement('canvas'); c.width = imgs[0].width; c.height = imgs.reduce((a, i) => a + i.height + 6, 0); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); let y = 0; imgs.forEach((i) => { x.drawImage(i, 0, y); y += i.height + 6; }); return c.toDataURL(); })()`);
  console.log('writing');
  fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
  app.quit();
});
