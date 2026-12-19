'use strict';
const {contextBridge, ipcRenderer} = require('electron');
contextBridge.exposeInMainWorld('petsUpdater', {
  check: () => ipcRenderer.invoke('pos-update:check'),
  install: () => ipcRenderer.invoke('pos-update:install'),
  onProgress: callback => {
    if (typeof callback !== 'function') return;
    const handler = (_event, percent) => callback(percent);
    ipcRenderer.on('pos-update:progress', handler);
    return () => ipcRenderer.removeListener('pos-update:progress', handler);
  }
});
