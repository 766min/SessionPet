const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('home', {
  get: () => ipcRenderer.invoke('home:get'),
  set: (key, value) => ipcRenderer.invoke('home:set', key, value),
  openFolder: (p) => ipcRenderer.invoke('home:open-folder', p),
  openLink: (url) => ipcRenderer.invoke('home:open-link', url),
  resetPositions: () => ipcRenderer.invoke('home:reset-positions'),
  quit: () => ipcRenderer.invoke('home:quit'),
  onUpdate: (fn) => ipcRenderer.on('home:update', (_e, s) => fn(s)),
});
