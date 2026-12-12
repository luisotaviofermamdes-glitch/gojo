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
// Argumentos de JVM para G1GC (pausas menores, menos travadas)
const JVM_ARGS = [
  '-XX:+UseG1GC',
  '-XX:+ParallelRefProcEnabled',
  '-XX:MaxGCPauseMillis=200',
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+DisableExplicitGC',
  '-XX:G1HeapRegionSize=8M',
  '-XX:G1ReservePercent=20',
  '-XX:+PerfDisableSharedMem',
];

// mode: 'account' (conta Microsoft que possui o jogo) ou 'demo' (demo oficial da Mojang, gratuito)
async function play(profile, send, mode = 'account') {
  const t0 = Date.now();
  const mark = (label) => send({ log: `[tempo] ${label}: ${((Date.now() - t0) / 1000).toFixed(1)}s\n` });
  const cfg = config.get();
  const demo = mode === 'demo';
  const authorization = demo
    ? { access_token: '', client_token: '', uuid: '00000000000000000000000000000000', name: 'Demo', user_properties: '{}', meta: { type: 'mojang', demo: true } }
    : await auth.getAuthorization();
  mark('autenticação');
  const java = await javaMgr.resolve(profile.mc, send);
  mark('java pronto');
  const ramMax = Math.max(cfg.ramMax, 512);
  const ramMin = Math.min(cfg.ramMin, ramMax);

  const launcher = new Client();
  let lastType = null;
  launcher.on('progress', (e) => {
    if (e.type !== lastType) { lastType = e.type; mark(`fase ${e.type}`); }
    send({ text: `Baixando ${e.type}`, current: e.task, total: e.total });
  });
  launcher.on('package-extract', () => send({ text: 'Extraindo bibliotecas…' }));
  launcher.on('debug', (m) => send({ log: m + '\n' }));
  let started = false;
  launcher.on('data', (m) => {
    if (!started && /Sound engine started|Setting user/.test(m)) { started = true; mark('jogo iniciado'); }
    send({ log: m + '\n' });
  });
  launcher.on('close', (code) => send({ text: `Jogo encerrado (código ${code}).`, done: true }));

  send({ text: `Iniciando com Java ${java.major} e ${ramMax} MB de RAM…` });
  const proc = await launcher.launch({
    authorization,
    root: config.ROOT,
    customArgs: JVM_ARGS,
    features: demo ? { is_demo_user: true, demo_user: true } : {},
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
