const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vymera', {
  makeQr: (text) => ipcRenderer.invoke('qr:make', text),
});
