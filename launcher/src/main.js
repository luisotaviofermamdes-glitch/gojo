const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const javaMgr = require('./java');
const { register } = require('./ipc/handlers');

let win;
const send = (payload) => win && !win.isDestroyed() && win.webContents.send('progress', payload);

function createWindow() {
  win = new BrowserWindow({
    width: 1100, height: 720, minWidth: 900, minHeight: 600,
    backgroundColor: '#0b0b14',
    title: 'Gojo Launcher',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(() => {
  register(send);
  createWindow();
  javaMgr.detectCached().catch(() => {}); // pré-aquece a lista de Java em segundo plano
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
