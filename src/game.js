const fs = require('fs');
const path = require('path');
const { Client } = require('minecraft-launcher-core');
const config = require('./config');
const auth = require('./auth');
const javaMgr = require('./java');
const { slug } = require('./util');

function instanceDir(profile) {
  const dir = path.join(config.dirs.instances, profile.id);
  for (const sub of ['mods', 'resourcepacks', 'saves', 'shaderpacks']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  return dir;
}

// 2 + 7. Instala (baixa) o Minecraft Java na primeira execução e inicia com a RAM escolhida
async function play(profile, send) {
  const cfg = config.get();
  const authorization = await auth.getAuthorization();
  const java = await javaMgr.resolve(profile.mc, send);
  const ramMax = Math.max(cfg.ramMax, 512);
  const ramMin = Math.min(cfg.ramMin, ramMax);

  const launcher = new Client();
  launcher.on('progress', (e) => send({ text: `Baixando ${e.type}`, current: e.task, total: e.total }));
  launcher.on('package-extract', () => send({ text: 'Extraindo bibliotecas…' }));
  launcher.on('debug', (m) => send({ log: m + '\n' }));
  launcher.on('data', (m) => send({ log: m + '\n' }));
  launcher.on('close', (code) => send({ text: `Jogo encerrado (código ${code}).`, done: true }));

  send({ text: `Iniciando com Java ${java.major} e ${ramMax} MB de RAM…` });
  const proc = await launcher.launch({
    authorization,
    root: config.ROOT,
    javaPath: java.path,
    version: { number: profile.mc, type: 'release', ...(profile.customId ? { custom: profile.customId } : {}) },
    memory: { max: `${ramMax}M`, min: `${ramMin}M` },
    overrides: { gameDirectory: instanceDir(profile) },
  });
  if (!proc) throw new Error('Não foi possível iniciar o jogo.');
  return true;
}

function makeProfile({ name, mc, loader, loaderVersion, customId }) {
  const id = slug(name) + '-' + Date.now().toString(36);
  return { id, name, mc, loader, loaderVersion: loaderVersion || null, customId: customId || null };
}

module.exports = { play, instanceDir, makeProfile };
