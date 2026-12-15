const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pet', {
  onSettings: (fn) => ipcRenderer.on('pet:settings', (_e, settings) => fn(settings)),
  onSession: (fn) => ipcRenderer.on('session', (_e, s) => fn(s)),
  onLayout: (fn) => ipcRenderer.on('layout', (_e, l) => fn(l)),
  setOpen: (v) => ipcRenderer.send('set-open', v),
  hit: (on) => ipcRenderer.send('hit', on),
  dragStart: (p) => ipcRenderer.send('drag-start', p),
  dragMove: (p) => ipcRenderer.send('drag-move', p),
  dragEnd: (moved) => ipcRenderer.send('drag-end', moved),
  menu: () => ipcRenderer.send('menu'),
});
