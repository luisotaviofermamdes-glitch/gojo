const { app, BrowserWindow, ipcMain, shell } = require('electron');
const os = require('os');
const path = require('path');

const config = require('./src/config');
const auth = require('./src/auth');
const javaMgr = require('./src/java');
const loaders = require('./src/loaders');
const game = require('./src/game');
const modrinth = require('./src/modrinth');
const system = require('./src/system');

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
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

// Todo handler devolve { ok, data } ou { ok:false, error }
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (err) { return { ok: false, error: err.message || String(err) }; }
  });
}

// --- Configurações (salvas em %APPDATA%\.gojo\config.json) ---
handle('settings:get', () => ({
  ...config.get(), msToken: undefined,
  totalRamMb: Math.floor(os.totalmem() / 1024 / 1024),
  dataDir: config.ROOT,
}));
handle('settings:set', (patch) => {
  const allowed = ['edition', 'ramMax', 'ramMin', 'javaPref', 'lastProfile'];
  const clean = {};
  for (const k of allowed) if (k in patch) clean[k] = patch[k];
  if ('nickname' in patch) {
    if (!auth.validNick(patch.nickname)) throw new Error('Nickname inválido (3–16 letras, números ou _).');
    clean.nickname = patch.nickname;
  }
  if ('accountMode' in patch && ['offline', 'microsoft'].includes(patch.accountMode)) clean.accountMode = patch.accountMode;
  if (clean.ramMax) clean.ramMax = Math.max(1024, Math.min(Number(clean.ramMax), Math.floor(os.totalmem() / 1024 / 1024)));
  if (clean.ramMin) clean.ramMin = Math.max(512, Number(clean.ramMin));
  config.set(clean);
  return true;
});

// --- Conta ---
handle('auth:status', () => auth.status());
handle('auth:login', () => auth.loginMicrosoft());
handle('auth:logout', () => auth.logoutMicrosoft());

// --- Java ---
handle('java:list', () => javaMgr.detect());
handle('java:install', (major) => javaMgr.install(Number(major), send));

// --- Perfis / versões ---
handle('mc:versions', () => loaders.mcVersions());
handle('profile:list', () => config.get().profiles);
handle('profile:create', async ({ name, mc, loader }) => {
  if (!name || !mc) throw new Error('Informe nome e versão.');
  const info = await loaders.installLoader(loader, mc, send);
  const profile = game.makeProfile({ name, mc, loader, ...info });
  game.instanceDir(profile);
  const cfg = config.get();
  config.set({ profiles: [...cfg.profiles, profile], lastProfile: profile.id });
  send({ text: `Perfil "${name}" criado.`, done: true });
  return profile;
});
handle('profile:delete', (id) => {
  const cfg = config.get();
  config.set({ profiles: cfg.profiles.filter((p) => p.id !== id), lastProfile: cfg.lastProfile === id ? null : cfg.lastProfile });
  return true;
});

// --- Jogar ---
handle('game:play', async (id) => {
  const profile = config.get().profiles.find((p) => p.id === id);
  if (!profile) throw new Error('Perfil não encontrado.');
  config.set({ lastProfile: id });
  await game.play(profile, send);
  return true;
});

// --- Mods e packs ---
handle('modrinth:search', (q) => modrinth.search(q));
handle('modrinth:install', (q) => modrinth.installProject(q, send));

// --- Pastas e Minecraft Launcher oficial ---
handle('folder:open', (kind, profileId) => system.openFolder(kind, profileId));
handle('launcher:check', () => system.officialLauncher());
handle('launcher:download', () => system.openOfficialDownload());

// --- Bedrock ---
handle('bedrock:status', () => system.bedrockStatus());
handle('bedrock:install', () => system.bedrockInstall());
handle('bedrock:launch', () => system.bedrockLaunch());

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
