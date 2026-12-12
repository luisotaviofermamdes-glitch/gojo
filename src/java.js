const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const AdmZip = require('adm-zip');
const config = require('./config');
const { download } = require('./util');

const isWin = process.platform === 'win32';
const exe = isWin ? 'java.exe' : 'java';

// Java exigido por cada versão do Minecraft
function requiredMajor(mc) {
  const [, minor, patch = 0] = mc.split('.').map(Number);
  if (minor <= 16) return 8;
  if (minor === 17) return 17;
  if (minor < 20 || (minor === 20 && patch < 5)) return 17;
  return 21;
}

function probe(javaPath) {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { timeout: 8000 }, (err, _o, stderr) => {
      if (err) return resolve(null);
      const m = /version "(\d+)(?:\.(\d+))?/.exec(stderr);
      if (!m) return resolve(null);
      const major = m[1] === '1' ? Number(m[2]) : Number(m[1]);
      resolve({ path: javaPath, major });
    });
  });
}

function candidates() {
  const list = ['java'];
  const roots = [];
  if (isWin) {
    for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) {
      for (const vendor of ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto']) {
        roots.push(path.join(base, vendor));
      }
    }
  } else {
    roots.push('/usr/lib/jvm', '/Library/Java/JavaVirtualMachines');
  }
  roots.push(config.dirs.runtime);
  for (const r of roots) {
    if (!fs.existsSync(r)) continue;
    for (const d of fs.readdirSync(r)) {
      for (const sub of ['bin', 'Contents/Home/bin']) {
        const p = path.join(r, d, sub, exe);
        if (fs.existsSync(p)) list.push(p);
      }
      // runtime baixado: runtime/java21/<jdk-xxx>/bin
      const inner = path.join(r, d);
      if (fs.statSync(inner).isDirectory()) {
        for (const d2 of fs.readdirSync(inner)) {
          const p = path.join(inner, d2, 'bin', exe);
          if (fs.existsSync(p)) list.push(p);
        }
      }
    }
  }
  return list;
}

let cache = null;

async function detect() {
  const found = (await Promise.all(candidates().map(probe))).filter(Boolean);
  const seen = new Set();
  return found.filter((j) => (seen.has(j.path) ? false : seen.add(j.path)));
}

// 6. Baixa o Java (Temurin) automaticamente se não houver
async function install(major, send = () => {}) {
  const osName = isWin ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  const arch = os.arch() === 'arm64' ? 'aarch64' : 'x64';
  const url = `https://api.adoptium.net/v3/binary/latest/${major}/ga/${osName}/${arch}/jre/hotspot/normal/eclipse`;
  const target = path.join(config.dirs.runtime, `java${major}`);
  const zipPath = path.join(config.dirs.cache, `java${major}.zip`);
  send({ text: `Baixando Java ${major}…` });
  await download(url, zipPath);
  send({ text: `Extraindo Java ${major}…` });
  fs.rmSync(target, { recursive: true, force: true });
  new AdmZip(zipPath).extractAllTo(target, true); // (tar.gz em Linux/macOS: instale o Java pelo sistema)
  const list = await detect();
  cache = list;
  const j = list.find((x) => x.major === major && x.path.includes(`java${major}`));
  if (!j) throw new Error(`Falha ao instalar o Java ${major}.`);
  return j;
}

// Escolhe o Java para um perfil: respeita a preferência do usuário
async function resolve(mc, send) {
  const pref = config.get().javaPref;
  const want = pref === 'auto' ? requiredMajor(mc) : Number(pref);
  const list = await detectCached();
  let hit = list.find((j) => j.major === want) || (pref === 'auto' ? list.find((j) => j.major > want) : null);
  if (!hit) hit = await install(want, send);
  return hit;
}

// Cache em memória: a detecção roda uma vez ao abrir o app, não a cada clique em Jogar
async function detectCached() {
  if (!cache) cache = await detect();
  return cache;
}

module.exports = { detect, detectCached, install, resolve, requiredMajor };
