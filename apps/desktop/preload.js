const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vymera', {
  makeQr: (text) => ipcRenderer.invoke('qr:make', text),
});

contextBridge.exposeInMainWorld('vymeraDesktop', {
  isDesktop: true,
  notify: (payload) => ipcRenderer.send('desktop:notify', payload || {}),
  isBackground: () => ipcRenderer.sendSync('desktop:is-background'),
  onActivate: (callback) => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('desktop:activate', (_event, payload) => callback(payload || {}));
  },
  retry: () => ipcRenderer.send('desktop:retry'),
});
