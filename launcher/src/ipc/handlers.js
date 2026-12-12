const { ipcMain } = require('electron');
const os = require('os');
const config = require('../settings/config');
const auth = require('../microsoft/auth');
const javaMgr = require('../java');
const loaders = require('../profiles/loaders');
const game = require('../play/launch');
const modrinth = require('../mods/modrinth');
const system = require('../shell/system');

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
    const allowed = ['edition', 'ramMax', 'ramMin', 'javaPref', 'lastProfile'];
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

  // Jogar: mode 'account' (conta que possui o jogo) ou 'demo' (demo oficial)
  handle('game:play', async (id, mode) => {
    const profile = config.get().profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Perfil não encontrado.');
    config.set({ lastProfile: id });
    await game.play(profile, send, mode === 'demo' ? 'demo' : 'account');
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
}

module.exports = { register };
