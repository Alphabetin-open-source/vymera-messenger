const {
  app,
  BrowserWindow,
  ipcMain,
  session,
  Notification,
  shell,
  Menu,
  Tray,
  nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');

const WEB_URL = process.env.VYMERA_WEB_URL || 'https://api.vymera.app/web/';
const APP_ID = 'app.vymera.desktop';
const ICON_PATH = path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
const ALLOWED_HOSTS = new Set([
  'api.vymera.app',
  'vymera.app',
  'www.vymera.app',
]);

let mainWindow = null;
let splashWindow = null;
let tray = null;
let quitting = false;

app.setAppUserModelId(APP_ID);

ipcMain.handle('qr:make', (_event, text) =>
  QRCode.toDataURL(String(text || ''), { width: 320, margin: 1 })
);

ipcMain.on('desktop:is-background', (event) => {
  event.returnValue = isWindowInBackground();
});

ipcMain.on('desktop:notify', (_event, payload) => {
  showDesktopNotification(payload || {});
});

ipcMain.on('desktop:retry', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(WEB_URL);
});

function isWindowInBackground() {
  if (!mainWindow || mainWindow.isDestroyed()) return true;
  return mainWindow.isMinimized() || !mainWindow.isVisible() || !mainWindow.isFocused();
}

function iconImage() {
  return nativeImage.createFromPath(ICON_PATH);
}

function allowedUrl(urlString) {
  try {
    const url = new URL(urlString);
    if (url.protocol === 'file:') return true;
    return url.protocol === 'https:' && ALLOWED_HOSTS.has(url.hostname);
  } catch (e) {
    return false;
  }
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createSplash() {
  splashWindow = new BrowserWindow({
    width: 420,
    height: 280,
    frame: false,
    resizable: false,
    movable: true,
    show: true,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#111b21',
    icon: ICON_PATH,
    webPreferences: { sandbox: true },
  });
  splashWindow.loadFile(path.join(__dirname, 'splash.html'));
}

function closeSplash() {
  if (splashWindow && !splashWindow.isDestroyed()) splashWindow.close();
  splashWindow = null;
}

function attachNavigationGuards(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (allowedUrl(url) && /\/web(\/|$)/.test(url)) return { action: 'allow' };
    shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (allowedUrl(url)) return;
    event.preventDefault();
    shell.openExternal(url);
  });
}

function injectDesktopBridge(win) {
  const source = fs.readFileSync(path.join(__dirname, 'inject-desktop-bridge.js'), 'utf8');
  win.webContents.executeJavaScript(source).catch(() => {});
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
    title: 'Vymera',
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#111b21',
    icon: ICON_PATH,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
    },
  });

  Menu.setApplicationMenu(null);
  attachNavigationGuards(mainWindow);

  mainWindow.webContents.on('page-title-updated', (event) => {
    event.preventDefault();
    if (!mainWindow.isDestroyed()) mainWindow.setTitle('Vymera');
  });

  const hideServerChrome = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.insertCSS(
      '.server-row{display:none!important;visibility:hidden!important;height:0!important;margin:0!important;padding:0!important;overflow:hidden!important}'
    ).catch(() => {});
    injectDesktopBridge(mainWindow);
  };

  mainWindow.webContents.on('dom-ready', hideServerChrome);

  mainWindow.webContents.on('did-finish-load', () => {
    hideServerChrome();
    closeSplash();
    if (!mainWindow.isDestroyed()) mainWindow.show();
    if (process.env.VYMERA_NOTIFY_TEST === '1') {
      setTimeout(() => {
        showDesktopNotification({
          kind: 'message',
          title: 'Vymera',
          body: 'Desktop notifications are working.',
          tag: 'vymera-notify-test',
          force: true,
        });
      }, 800);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    closeSplash();
    mainWindow.loadFile(path.join(__dirname, 'offline.html'));
    mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (quitting || process.platform === 'darwin') return;
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.loadURL(WEB_URL);
}

function showDesktopNotification(payload) {
  if (!Notification.isSupported()) return;
  const force = !!payload.force || process.env.VYMERA_NOTIFY_TEST === '1';
  if (!force && !isWindowInBackground()) return;

  const title = String(payload.title || 'Vymera').slice(0, 80);
  const body = String(payload.body || (payload.kind === 'call' ? 'Incoming call' : 'New message')).slice(0, 180);
  const notification = new Notification({
    title,
    body,
    icon: iconImage(),
    silent: false,
    timeoutType: payload.kind === 'call' ? 'never' : 'default',
    urgency: payload.kind === 'call' ? 'critical' : 'normal',
  });

  notification.on('click', () => {
    showMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:activate', {
        kind: payload.kind || 'message',
        conversation: payload.conversation || null,
      });
    }
  });

  notification.show();

  try {
    fs.appendFileSync(
      path.join(app.getPath('userData'), 'notification-log.txt'),
      `${new Date().toISOString()} ${payload.kind || 'message'} ${title} — ${body}\n`
    );
  } catch (e) {}
}

function createTray() {
  tray = new Tray(iconImage());
  tray.setToolTip('Vymera');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Vymera', click: () => showMainWindow() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        quitting = true;
        app.quit();
      },
    },
  ]));
  tray.on('click', () => showMainWindow());
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
      cb(['media', 'microphone', 'camera', 'display-capture', 'notifications'].includes(permission));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
      ['media', 'microphone', 'camera', 'display-capture', 'notifications'].includes(permission)
    );

    createSplash();
    createMainWindow();
    createTray();
  });
}

app.on('activate', () => {
  showMainWindow();
});

app.on('before-quit', () => {
  quitting = true;
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && quitting) app.quit();
});
