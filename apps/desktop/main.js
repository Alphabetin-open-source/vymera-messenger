const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('path');
const QRCode = require('qrcode');

// Renderer asks the main process to draw the pairing QR — keeps Node
// modules out of the renderer (contextIsolation stays on).
ipcMain.handle('qr:make', (_event, text) =>
  QRCode.toDataURL(text, { width: 320, margin: 1 })
);

// Calls need camera/mic — auto-grant media permissions inside the app.
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'microphone', 'camera', 'display-capture'].includes(permission));
  });
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: 'Vymera',
    autoHideMenuBar: true,
    backgroundColor: '#111b21',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(createWindow);

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
