const { ipcMain, dialog, BrowserWindow, shell } = require('electron');
const os = require('os');
const fsSafeMkdir = (dir) => require('fs').mkdirSync(dir, { recursive: true });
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

  // Monitor de desempenho: CPU do processo Gojo e memória do sistema.
  let previousCpu = process.cpuUsage();
  let previousCpuTime = process.hrtime.bigint();
  handle('system:stats', () => {
    const cpuNow = process.cpuUsage(previousCpu);
    const timeNow = process.hrtime.bigint();
    const elapsedUs = Number(timeNow - previousCpuTime) / 1000;
    const cores = Math.max(1, os.cpus().length);
    const cpuPercent = elapsedUs > 0 ? Math.min(100, ((cpuNow.user + cpuNow.system) / (elapsedUs * cores)) * 100) : 0;
    previousCpu = process.cpuUsage();
    previousCpuTime = timeNow;
    const total = os.totalmem();
    const free = os.freemem();
    const used = total - free;
    return {
      cpuPercent: Math.round(cpuPercent),
      ramUsedMb: Math.round(used / 1024 / 1024),
      ramTotalMb: Math.round(total / 1024 / 1024),
      appRamMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    };
  });

  // Mundos e cópias de segurança ZIP por perfil.
  const backupRoot = require('path').join(config.ROOT, 'backups');
  handle('backup:worlds', (profileId) => {
    const profile = config.get().profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Seleciona um perfil válido.');
    const fs = require('fs');
    const path = require('path');
    const saves = path.join(game.instanceDir(profile), 'saves');
    if (!fs.existsSync(saves)) return [];
    return fs.readdirSync(saves, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  });
  handle('backup:list', (profileId) => {
    const fs = require('fs');
    const path = require('path');
    const dir = path.join(backupRoot, String(profileId || '').replace(/[^a-zA-Z0-9_-]/g, ''));
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
      .map((entry) => {
        const full = path.join(dir, entry.name);
        return { name: entry.name, size: fs.statSync(full).size };
      }).sort((a, b) => b.name.localeCompare(a.name));
  });
  handle('backup:create', (profileId, worldName) => {
    const profile = config.get().profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Perfil não encontrado.');
    const fs = require('fs');
    const path = require('path');
    const safeWorld = String(worldName || '');
    if (!safeWorld || safeWorld !== path.basename(safeWorld) || safeWorld.includes('..')) throw new Error('Nome de mundo inválido.');
    const source = path.join(game.instanceDir(profile), 'saves', safeWorld);
    if (!fs.existsSync(source) || !fs.statSync(source).isDirectory()) throw new Error('O mundo selecionado não existe.');
    const AdmZip = require('adm-zip');
    const dir = path.join(backupRoot, profile.id.replace(/[^a-zA-Z0-9_-]/g, ''));
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, safeWorld.replace(/[^a-zA-Z0-9_-]/g, '_') + '-' + stamp + '.zip');
    const zip = new AdmZip();
    zip.addLocalFolder(source, safeWorld);
    zip.writeZip(file);
    return { name: path.basename(file), path: file, size: fs.statSync(file).size };
  });
  handle('backup:open', () => {
    fsSafeMkdir(backupRoot);
    return shell.openPath(backupRoot);
  });
  handle('backup:restore', (profileId, backupName) => {
    const profile = config.get().profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Perfil não encontrado.');
    const fs = require('fs');
    const path = require('path');
    const AdmZip = require('adm-zip');
    const safeProfile = String(profile.id).replace(/[^a-zA-Z0-9_-]/g, '');
    const safeFile = String(backupName || '');
    if (!safeFile || safeFile !== path.basename(safeFile) || !safeFile.toLowerCase().endsWith('.zip')) {
      throw new Error('Nome de cópia inválido.');
    }
    const archivePath = path.join(backupRoot, safeProfile, safeFile);
    if (!fs.existsSync(archivePath) || !fs.statSync(archivePath).isFile()) throw new Error('A cópia selecionada não existe.');
    const zip = new AdmZip(archivePath);
    const entries = zip.getEntries();
    if (!entries.length) throw new Error('A cópia está vazia ou danificada.');
    let worldName = null;
    for (const entry of entries) {
      const raw = String(entry.entryName || '');
      if (!raw || raw.includes('\\') || raw.startsWith('/') || /^[A-Za-z]:/.test(raw)) throw new Error('A cópia contém caminhos inválidos.');
      const parts = raw.split('/').filter(Boolean);
      if (!parts.length || parts.some((part) => part === '.' || part === '..')) throw new Error('A cópia contém caminhos não permitidos.');
      if (!worldName) worldName = parts[0];
      if (parts[0] !== worldName) throw new Error('A cópia contém mais de um mundo.');
    }
    if (!worldName || worldName !== path.basename(worldName) || worldName.includes(':')) throw new Error('Nome de mundo inválido na cópia.');
    const saves = path.join(game.instanceDir(profile), 'saves');
    fs.mkdirSync(saves, { recursive: true });
    const target = path.join(saves, worldName);
    const stage = path.join(saves, '.gojo-restore-' + Date.now());
    const previous = path.join(saves, '.gojo-previous-' + Date.now());
    fs.mkdirSync(stage, { recursive: true });
    zip.extractAllTo(stage, false);
    const stagedWorld = path.join(stage, worldName);
    if (!fs.existsSync(stagedWorld) || !fs.statSync(stagedWorld).isDirectory()) {
      fs.rmSync(stage, { recursive: true, force: true });
      throw new Error('A cópia não contém uma pasta de mundo válida.');
    }
    let movedCurrent = false;
    try {
      if (fs.existsSync(target)) {
        // Guarda automaticamente o mundo atual antes de o substituir.
        const safetyDir = path.join(backupRoot, safeProfile);
        fs.mkdirSync(safetyDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const safetyZip = new AdmZip();
        safetyZip.addLocalFolder(target, worldName);
        safetyZip.writeZip(path.join(safetyDir, worldName + '-antes-restauro-' + stamp + '.zip'));
        fs.renameSync(target, previous);
        movedCurrent = true;
      }
      fs.renameSync(stagedWorld, target);
      fs.rmSync(previous, { recursive: true, force: true });
      fs.rmSync(stage, { recursive: true, force: true });
      return { world: worldName, safetyCopyCreated: movedCurrent };
    } catch (err) {
      if (movedCurrent && !fs.existsSync(target) && fs.existsSync(previous)) fs.renameSync(previous, target);
      fs.rmSync(stage, { recursive: true, force: true });
      throw new Error('Não foi possível restaurar. Fecha o Minecraft e tenta novamente. ' + (err.message || err));
    }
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
  handle('bedrock:preview-status', () => system.bedrockPreviewStatus());
  handle('bedrock:preview-launch', () => system.bedrockPreviewLaunch());
  handle('bedrock:preview', () => shell.openExternal('https://www.minecraft.net/en-us/article/minecraft-preview-faq'));
  handle('bedrock:server', async (host, port) => {
    host = String(host || '').trim();
    port = Number(port);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('IP ou porta inválidos.');
    const status = await system.bedrockStatus();
    if (!status.installed) throw new Error('Instale o Bedrock primeiro.');
    await shell.openExternal('minecraft://?addExternalServer=' + encodeURIComponent('Gojo|' + host + ':' + port));
  });
  handle('bedrock:install', () => system.bedrockInstall());
  handle('bedrock:launch', () => system.bedrockLaunch());
}

module.exports = { register };
