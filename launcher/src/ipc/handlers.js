const { ipcMain, dialog, BrowserWindow, shell } = require('electron');
const os = require('os');
const config = require('../settings/config');
const auth = require('../microsoft/auth');
const javaMgr = require('../java');
const loaders = require('../profiles/loaders');
const game = require('../play/launch');
const modrinth = require('../mods/modrinth');
const customMods = require('../mods/custom');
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
    const allowed = ['edition', 'ramMax', 'ramMin', 'javaPref', 'lastProfile', 'offlineUsername', 'theme'];
    const clean = {};
    for (const k of allowed) if (k in patch) clean[k] = patch[k];
    if ('accountMode' in patch && ['microsoft', 'offline', 'none'].includes(patch.accountMode)) clean.accountMode = patch.accountMode;
    if ('offlineUsername' in clean) {
      clean.offlineUsername = String(clean.offlineUsername).trim();
      if (!/^[A-Za-z0-9_]{3,16}$/.test(clean.offlineUsername)) throw new Error('Nickname local inválido: usa 3 a 16 letras, números ou _.');
    }
    const safeRamMax = Math.max(512, Math.floor((os.totalmem() / 1024 / 1024) * 0.5));
    if ('ramMax' in clean) clean.ramMax = Math.max(512, Math.min(Number(clean.ramMax) || 2048, safeRamMax));
    if ('ramMin' in clean) clean.ramMin = Math.min(Math.max(512, Number(clean.ramMin) || 512), Number(clean.ramMax || config.get().ramMax), safeRamMax);
    config.set(clean);
    return true;
  });

  // Conta
  handle('auth:status', () => auth.status());
  handle('auth:login', () => auth.loginMicrosoft());
  handle('auth:logout', () => auth.logoutMicrosoft());
  handle('auth:login-elyby', (username, password, code) => auth.loginElyby(username, password, code));
  handle('auth:select', (id) => auth.selectAccount(id));
  handle('auth:create-local', (username) => auth.createOfflineAccount(username));
  handle('auth:remove', (id) => auth.removeAccount(id));
  handle('skin:upload', async (model) => {
    const win = BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, {
      title: 'Escolher skin do Minecraft Java',
      properties: ['openFile'],
      filters: [{ name: 'Imagem PNG (64×64 ou 64×32)', extensions: ['png'] }],
    });
    if (picked.canceled || !picked.filePaths.length) return { cancelled: true };
    const result = await auth.uploadSkin(picked.filePaths[0], model);
    if (result.externalUrl) {
      await shell.openExternal(result.externalUrl);
      return { ...result, opened: true };
    }
    return result;
  });

  // Java
  handle('java:list', () => javaMgr.detect());
  handle('java:install', (major) => javaMgr.install(Number(major), send));
  handle('java:prepare', (mc) => javaMgr.resolve(String(mc), send));

  // Perfis e versões
  handle('mc:versions', (type) => loaders.mcVersions(type));
  handle('loader:versions', (mc, loader) => loaders.loaderVersions(String(mc), String(loader)));
  handle('profile:list', () => config.get().profiles);
  handle('profile:create', async ({ name, mc, loader, version }) => {
    if (!name || !mc) throw new Error('Informe nome e versão.');
    const mcType = await loaders.mcVersionType(mc);
    const info = await loaders.installLoader(loader, mc, send, version || null);
    const profile = game.makeProfile({ name, mc, mcType, loader, ...info });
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

  // Jogar com Perfil Local ou conta Microsoft.
  handle('game:play', async (id, mode, server) => {
    const profile = config.get().profiles.find((p) => p.id === id);
    if (!profile) throw new Error('Perfil não encontrado.');
    config.set({ lastProfile: id });
    const addr = server ? cleanAddress(server) : null;
    const launchMode = mode === 'offline' || mode === 'microsoft' ? mode : 'account';
    await game.play(profile, send, launchMode, 1, addr);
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

  // Adicionar um ficheiro .jar local à pasta mods do perfil selecionado.
  handle('mod:upload', async (profileId) => {
    const profile = config.get().profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Selecione um perfil válido.');
    if (!profile.loader || profile.loader === 'vanilla') throw new Error('Este perfil é Vanilla. Crie um perfil com Fabric, Forge, NeoForge ou Quilt para usar mods.');
    const win = BrowserWindow.getAllWindows()[0];
    const picked = await dialog.showOpenDialog(win, {
      title: 'Selecionar mod do Minecraft',
      properties: ['openFile'],
      filters: [{ name: 'Mods do Minecraft (.jar)', extensions: ['jar'] }],
    });
    if (picked.canceled || !picked.filePaths.length) return { cancelled: true };
    const source = picked.filePaths[0];
    const stat = require('fs').statSync(source);
    if (!stat.isFile() || stat.size === 0) throw new Error('O ficheiro selecionado está vazio ou é inválido.');
    if (stat.size > 200 * 1024 * 1024) throw new Error('O mod excede o limite de 200 MB.');
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(game.instanceDir(profile), 'mods');
    fs.mkdirSync(dir, { recursive: true });
    const name = path.basename(source);
    const destination = path.join(dir, name);
    if (fs.existsSync(destination)) throw new Error('Já existe um mod com esse nome nesta pasta.');
    fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    return { name, profile: profile.name };
  });

  // Lista os ficheiros .jar instalados no perfil selecionado.
  handle('mod:list', (profileId) => {
    const profile = config.get().profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Seleciona um perfil válido para ver os mods.');
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(game.instanceDir(profile), 'mods');
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.jar'))
      .map((entry) => {
        const full = path.join(dir, entry.name);
        const stat = fs.statSync(full);
        return { name: entry.name, size: stat.size, updatedAt: stat.mtimeMs };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  // Remover apenas um ficheiro JAR do diretório de mods do perfil selecionado.
  handle('mod:remove', (profileId, fileName) => {
    const profile = config.get().profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Perfil não encontrado.');
    const fs = require('fs');
    const path = require('path');
    const safeName = path.basename(String(fileName || ''));
    if (safeName !== fileName || !safeName.toLowerCase().endsWith('.jar')) throw new Error('Nome de mod inválido.');
    const target = path.join(game.instanceDir(profile), 'mods', safeName);
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error('Este mod não existe no perfil.');
    fs.unlinkSync(target);
    return true;
  });

  // Mods próprios criados para o Gojo
  handle('custom-mods:list', () => customMods.list());
  handle('custom-mods:install', (q) => customMods.install(q, send));

  // Mods e packs
  handle('modrinth:search', (q) => modrinth.search(q));
  handle('modrinth:install', (q) => modrinth.installProject(q, send));
  handle('mods:recommended', (mc) => modrinth.installRecommended(mc, send));

  // Pastas e Minecraft Launcher oficial
  handle('folder:open', (kind, profileId) => system.openFolder(kind, profileId));
  handle('launcher:check', () => system.officialLauncher());
  handle('launcher:download', () => system.openOfficialDownload());
  handle('clients:open', (id) => system.openClientDownload(id));

  // Bedrock
  handle('bedrock:status', () => system.bedrockStatus());
  handle('bedrock:install', () => system.bedrockInstall());
  handle('bedrock:launch', () => system.bedrockLaunch());
}

module.exports = { register };
