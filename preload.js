const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  openFile: () => ipcRenderer.invoke('dialog:openFile'),
  parseFile: (filePath) => ipcRenderer.invoke('file:parse', filePath),
  applySkin: (params) => ipcRenderer.invoke('file:applySkin', params),
  openInFinder: (filePath) => ipcRenderer.invoke('file:openInFinder', filePath),
  getPresets: () => ipcRenderer.invoke('app:getPresets')
});
