const { ipcMain, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('../settings/config');
const auth = require('../microsoft/auth');
const javaMgr = require('../java');
const loaders = require('../profiles/loaders');
const game = require('../play/launch');
const modrinth = require('../mods/modrinth');
const system = require('../shell/system');

// Endereço de servidor: host ou host:porta (sem espaços nem caracteres estranhos)
function cleanAddress(v) {
  const a = String(v || '').trim();
  if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(a) || a.length > 100) {
    throw new Error('Endereço inválido. Use algo como mc.exemplo.com ou 192.168.0.10:25565.');
  }
  return a;
}

// Cada canal devolve { ok, data } ou { ok: false, error }
function register(send) {
  const handle = (channel, fn) => {
    ipcMain.handle(channel, async (_e, ...args) => {
      try { return { ok: true, data: await fn(...args) }; }
      catch (err) { return { ok: false, error: err.message || String(err) }; }
    });
  };

  // Configurações (%APPDATA%\.gojo\config.json)
  handle('settings:get', () => ({
    ...config.get(), msToken: undefined,
    totalRamMb: Math.floor(os.totalmem() / 1024 / 1024),
    dataDir: config.ROOT,
  }));
  handle('settings:set', (patch) => {
    const allowed = ['edition', 'ramMax', 'ramMin', 'javaPref', 'lastProfile', 'theme'];
    const clean = {};
    for (const k of allowed) if (k in patch) clean[k] = patch[k];
    if ('accountMode' in patch && patch.accountMode === 'microsoft') clean.accountMode = 'microsoft';
    if (clean.ramMax) clean.ramMax = Math.max(1024, Math.min(Number(clean.ramMax), Math.floor(os.totalmem() / 1024 / 1024)));
    if (clean.ramMin) clean.ramMin = Math.max(512, Number(clean.ramMin));
    config.set(clean);
    return true;
  });

  // Conta
  handle('auth:status', () => auth.status());
  handle('auth:login', () => auth.loginMicrosoft());
  handle('auth:logout', () => auth.logoutMicrosoft());

  // Java
  handle('java:list', () => javaMgr.detect());
  handle('java:install', (major) => javaMgr.install(Number(major), send));

  // Perfis e versões
  handle('mc:versions', () => loaders.mcVersions());
  handle('loader:versions', (mc, loader) => loaders.loaderVersions(String(mc), String(loader)));
  handle('profile:list', () => config.get().profiles);
  handle('profile:create', async ({ name, mc, loader, version }) => {
    if (!name || !mc) throw new Error('Informe nome e versão.');
    const info = await loaders.installLoader(loader, mc, send, version || null);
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

  // Jogar: mode 'account' (conta que possui o jogo) ou 'demo' (demo oficial)
  handle('game:play', async (id, mode, server) => {
    const profile = config.get().profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Perfil não encontrado.');
    config.set({ lastProfile: id });
    if (mode === 'demo' && server) throw new Error('O modo demo não entra em servidores. Use a conta Microsoft.');
    const addr = server ? cleanAddress(server) : null;
    await game.play(profile, send, mode === 'demo' ? 'demo' : 'account', 1, addr);
    return true;
  });

  // Servidores salvos por perfil
  handle('server:add', (profileId, name, address) => {
    const addr = cleanAddress(address);
    const profiles = config.get().profiles.map((p) => (p.id !== profileId ? p : {
      ...p, servers: [...(p.servers || []), { name: String(name || addr).slice(0, 40), address: addr }],
    }));
    config.set({ profiles });
    return true;
  });
  handle('server:remove', (profileId, index) => {
    const profiles = config.get().profiles.map((p) => (p.id !== profileId ? p : {
      ...p, servers: (p.servers || []).filter((_, i) => i !== Number(index)),
    }));
    config.set({ profiles });
    return true;
  });

  // Mods e packs
  handle('modrinth:search', (q) => modrinth.search(q));
  handle('modrinth:install', (q) => modrinth.installProject(q, send));
  handle('mods:recommended', (mc) => modrinth.installRecommended(mc, send));

  // Pastas e Minecraft Launcher oficial
  handle('folder:open', (kind, profileId) => system.openFolder(kind, profileId));
  handle('launcher:check', () => system.officialLauncher());
  handle('launcher:download', () => system.openOfficialDownload());

  // Bedrock
  handle('bedrock:status', () => system.bedrockStatus());
  handle('bedrock:install', () => system.bedrockInstall());
  handle('bedrock:launch', () => system.bedrockLaunch());

  // Foto de perfil escolhida pelo usuário (arquivo do computador, copiado para %APPDATA%\.gojo)
  const AVATAR_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
  const avatarFile = (ext) => path.join(config.ROOT, 'avatar' + ext);
  handle('avatar:get', () => {
    const ext = config.get().avatarExt;
    if (!ext || !fs.existsSync(avatarFile(ext))) return null;
    return `data:${AVATAR_MIME[ext]};base64,${fs.readFileSync(avatarFile(ext)).toString('base64')}`;
  });
  handle('avatar:choose', async () => {
    const r = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    if (!AVATAR_MIME[ext]) throw new Error('Use uma imagem PNG, JPG ou WEBP.');
    if (fs.statSync(src).size > 2 * 1024 * 1024) throw new Error('A imagem passa de 2 MB. Escolha uma menor.');
    fs.copyFileSync(src, avatarFile(ext));
    config.set({ avatarExt: ext });
    return `data:${AVATAR_MIME[ext]};base64,${fs.readFileSync(src).toString('base64')}`;
  });

  // Links oficiais (aba Downloads)
  handle('links:open', (url) => system.openLink(url));
}

module.exports = { register };
