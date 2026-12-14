const { app, BrowserWindow, shell } = require('electron');
const path = require('path');
const javaMgr = require('./java');
const config = require('./settings/config');
const game = require('./play/launch');
const { register } = require('./ipc/handlers');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let win;
let pendingPlay = false;
let launchingFromLink = false;
const send = (payload) => win && !win.isDestroyed() && win.webContents.send('progress', payload);

function createWindow() {
  if (win && !win.isDestroyed()) { win.focus(); return; }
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
  win.on('closed', () => { win = null; });
}

async function handleProtocolUrl(rawUrl) {
  if (!rawUrl || !/^gojo:\/\/play(?:[/?#]|$)/i.test(rawUrl) || launchingFromLink) return;
  launchingFromLink = true;
  createWindow();
  try {
    const profileId = config.get().lastProfile;
    const profile = config.get().profiles.find((item) => item.id === profileId);
    if (!profile) {
      send({ text: 'Abre o Gojo, cria ou seleciona um perfil e tenta novamente pelo site.', done: true });
      return;
    }
    send({ text: 'Pedido recebido do site Gojo. A iniciar o perfil selecionado…' });
    await game.play(profile, send, 'account', 1, null);
  } catch (error) {
    send({ text: error.message || String(error), done: true });
  } finally {
    launchingFromLink = false;
  }
}

if (gotLock) {
  app.on('second-instance', (_event, commandLine) => {
    const url = commandLine.find((arg) => /^gojo:\/\//i.test(arg));
    if (url) handleProtocolUrl(url);
    else createWindow();
  });
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleProtocolUrl(url);
  });

  const startupUrl = process.argv.find((arg) => /^gojo:\/\//i.test(arg));
  app.whenReady().then(() => {
    app.setAsDefaultProtocolClient('gojo');
    register(send);
    createWindow();
    javaMgr.detectCached().catch(() => {});
    if (startupUrl) handleProtocolUrl(startupUrl);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
