const fs = require('fs');
const path = require('path');
const os = require('os');
const { Client } = require('minecraft-launcher-core');
const config = require('../settings/config');
const auth = require('../microsoft/auth');
const javaMgr = require('../java');
const { slug } = require('../downloads/http');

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

function instanceDir(profile) {
  const dir = path.join(config.dirs.instances, profile.id);
  for (const sub of ['mods', 'resourcepacks', 'saves', 'shaderpacks']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  return dir;
}

// Marcador: o perfil já iniciou com sucesso nesta versão, então dá para pular a re-checagem de hash
const markerFile = (profile) => path.join(instanceDir(profile), '.gojo-verified');
const versionKey = (profile) => `${profile.mc}|${profile.customId || ''}`;
function isVerified(profile) {
  try { return fs.readFileSync(markerFile(profile), 'utf8') === versionKey(profile); } catch { return false; }
}
function markVerified(profile) { fs.writeFileSync(markerFile(profile), versionKey(profile)); }
function clearVerified(profile) { try { fs.unlinkSync(markerFile(profile)); } catch { /* não existe */ } }

// mode: 'offline' (Perfil Local) ou 'microsoft' (conta Microsoft).
// attempt: 1 = abertura rápida se verificada; 2 = verificação completa (após falha)
async function play(profile, send, mode = 'account', attempt = 1, server = null) {
  const t0 = Date.now();
  const mark = (label) => send({ log: `[tempo] ${label}: ${((Date.now() - t0) / 1000).toFixed(1)}s\n` });
  const cfg = config.get();
  const launchAccount = mode === 'account' ? await auth.launchContext() : null;
  const authorization = launchAccount ? launchAccount.authorization : await auth.getAuthorization(mode);
  const accountJvmArgs = launchAccount ? launchAccount.jvmArgs : [];
  if (launchAccount) {
    send({ text: `Iniciando Minecraft com ${launchAccount.account.name} (${launchAccount.account.type})…` });
    mark(`conta selecionada: ${launchAccount.account.name} [${launchAccount.account.type}]`);
  }
  mark('autenticação');
  const java = await javaMgr.resolve(profile.mc, send);
  mark('java pronto');
  // Reserva pelo menos metade da RAM física para o Windows, o launcher e outros processos.
  // Evita que a configuração antiga de 4 GB esgote a memória em portáteis com 4 GB.
  const physicalRamMb = Math.floor(os.totalmem() / 1024 / 1024);
  const safeRamMax = Math.max(512, Math.floor(physicalRamMb * 0.5));
  const ramMax = Math.max(512, Math.min(Number(cfg.ramMax) || 2048, safeRamMax));
  const ramMin = Math.min(Math.max(512, Number(cfg.ramMin) || 512), ramMax);

  const fast = attempt === 1 && isVerified(profile);
  send({ text: fast ? 'Abrindo (arquivos já verificados)…' : 'Verificando e preparando arquivos…' });

  const launcher = new Client();
  let lastType = null;

  // Agrupa linhas do log para não atualizar a interface a cada mensagem do Java.
  // Isso reduz a carga de IPC/DOM durante o arranque, sobretudo em PCs com pouca RAM.
  let pendingLog = '';
  let logTimer = null;
  const flushLog = () => {
    if (logTimer) { clearTimeout(logTimer); logTimer = null; }
    if (!pendingLog) return;
    const batch = pendingLog;
    pendingLog = '';
    send({ log: batch });
  };
  const queueLog = (message) => {
    pendingLog = (pendingLog + String(message)).slice(-12000);
    if (!logTimer) logTimer = setTimeout(flushLog, 120);
  };

  launcher.on('progress', (e) => {
    if (e.type !== lastType) { lastType = e.type; mark(`fase ${e.type}`); }
    send({ text: `Baixando ${e.type}`, current: e.task, total: e.total });
  });
  launcher.on('package-extract', () => send({ text: 'Extraindo bibliotecas…' }));
  launcher.on('debug', (m) => queueLog(m + '\n'));

  let started = false;
  launcher.on('data', (m) => {
    if (!started && /Sound engine started|Setting user/.test(m)) {
      started = true;
      mark('jogo iniciado');
      markVerified(profile);
    }
    queueLog(m + '\n');
  });

  launcher.on('close', (code) => {
    flushLog();
    // Falhou antes do jogo iniciar numa abertura rápida: provavelmente arquivo corrompido.
    if (code !== 0 && fast && !started) {
      clearVerified(profile);
      send({ text: 'Abertura rápida falhou; verificando tudo e tentando de novo…' });
      play(profile, send, mode, 2, server).catch((err) => send({ text: err.message, done: true }));
      return;
    }
    send({ text: `Jogo encerrado (código ${code}).`, done: true });
  });

  send({ text: `Iniciando com Java ${java.major} e ${ramMax} MB de RAM…` });
  const proc = await launcher.launch({
    authorization,
    root: config.ROOT,
    javaPath: java.path,
    version: { number: profile.mc, type: profile.mcType || 'release', ...(profile.customId ? { custom: profile.customId } : {}) },
    memory: { max: `${ramMax}M`, min: `${ramMin}M` },
    customArgs: [...JVM_ARGS, ...accountJvmArgs],
    customLaunchArgs: serverArgs(profile.mc, server),
    // MCLC usa 2 ligações por padrão; 6 acelera transferências iniciais sem exagerar
    // na concorrência para computadores modestos.
    overrides: { gameDirectory: instanceDir(profile), fastVerify: fast, maxSockets: 6 },
  });
  if (!proc) throw new Error('Não foi possível iniciar o jogo.');
  return true;
}

// Argumentos para entrar direto num servidor: 1.20+ usa --quickPlayMultiplayer; antes, --server/--port
function serverArgs(mc, server) {
  if (!server) return [];
  const [major, minor = 0] = String(mc).split('.').map(Number);
  const quickPlay = major >= 26 || (major === 1 && minor >= 20);
  if (quickPlay) return ['--quickPlayMultiplayer', server];
  const [host, port = '25565'] = server.split(':');
  return ['--server', host, '--port', port];
}

function makeProfile({ name, mc, mcType = 'release', loader, loaderVersion, customId }) {
  const id = slug(name) + '-' + Date.now().toString(36);
  return { id, name, mc, mcType, loader, loaderVersion: loaderVersion || null, customId: customId || null, servers: [] };
}

module.exports = { play, instanceDir, makeProfile, clearVerified };
