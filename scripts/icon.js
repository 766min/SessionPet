// Dev helper: makes the 256x256 app icon (assets/icon.png) from the apricot cat's idle frame.
// Run: electron tools\icon.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false });
  await w.loadURL('about:blank');
  const src = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '..', 'assets', 'skins', 'cat-apricot.png')).toString('base64');
  const url = await w.webContents.executeJavaScript(`(async () => {
    const i = new Image(); await new Promise((r) => { i.onload = r; i.src = ${JSON.stringify(src)}; });
    const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); x.imageSmoothingEnabled = false;
    x.fillStyle = '#fbf4ea'; x.beginPath(); x.roundRect(8, 8, 240, 240, 48); x.fill();
    x.drawImage(i, 0, 0, 26, 32, 37, 16, 182, 224);
    return c.toDataURL();
  })()`);
  fs.writeFileSync(path.join(__dirname, '..', 'assets', 'icon.png'), Buffer.from(url.split(',')[1], 'base64'));
  app.quit();
});
