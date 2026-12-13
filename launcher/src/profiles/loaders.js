const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../settings/config');
const javaMgr = require('../java');
const { getJson, download, UA } = require('../downloads/http');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const FORGE_META = 'https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml';
const NEOFORGE_META = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml';

async function versionManifest() { return getJson(MANIFEST); }

async function mcVersionType(mc) {
  const m = await versionManifest();
  const item = m.versions.find((v) => v.id === String(mc));
  if (!item) throw new Error(`A versão ${mc} não existe no manifesto oficial do Minecraft.`);
  return item.type;
}

async function mcVersions(type = 'release') {
  const allowed = ['release', 'snapshot', 'old_beta', 'old_alpha', 'all'];
  const filter = allowed.includes(String(type)) ? String(type) : 'release';
  const m = await versionManifest();
  return m.versions
    .filter((v) => filter === 'all' || v.type === filter)
    .map((v) => v.id);
}

async function readXmlVersions(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Não consegui ler a lista de versões (HTTP ${res.status}).`);
  return [...(await res.text()).matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
}

// Todas as versões de um loader para uma versão do Minecraft, da mais nova para a mais antiga
async function loaderVersions(mc, loader) {
  if (loader === 'fabric' || loader === 'quilt') {
    const base = loader === 'fabric' ? 'https://meta.fabricmc.net/v2/versions/loader' : 'https://meta.quiltmc.org/v3/versions/loader';
    const list = await getJson(`${base}/${mc}`);
    // estáveis primeiro (o padrão é a primeira da lista)
    const stable = list.filter((l) => l.loader.stable !== false).map((l) => l.loader.version);
    const rest = list.filter((l) => l.loader.stable === false).map((l) => l.loader.version);
    return [...stable, ...rest];
  }
  if (loader === 'forge') {
    const pre = `${mc}-`;
    return (await readXmlVersions(FORGE_META)).filter((v) => v.startsWith(pre)).map((v) => v.slice(pre.length)).reverse();
  }
  if (loader === 'neoforge') {
    // 1.21.1 -> 21.1.x; 26.1.2 -> 26.1.2.x
    const prefix = (mc.startsWith('1.') ? mc.slice(2) : mc) + '.';
    return (await readXmlVersions(NEOFORGE_META)).filter((v) => v.startsWith(prefix) && !v.includes('-')).reverse();
  }
  return [];
}

// Fabric e Quilt: baixam o perfil oficial do loader (JSON) e o salvam como versão customizada
async function installJsonLoader(loader, base, mc, lv) {
  const id = `${loader}-loader-${lv}-${mc}`;
  const profile = await getJson(`${base}/${mc}/${lv}/profile/json`);
  const dir = path.join(config.ROOT, 'versions', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(profile));
  return { loaderVersion: lv, customId: id };
}

async function installFabric(mc, send = () => {}, version = null) {
  send({ text: `Instalando Fabric para ${mc}…` });
  const lv = version || (await loaderVersions(mc, 'fabric'))[0];
  if (!lv) throw new Error(`Fabric não suporta o Minecraft ${mc}.`);
  return installJsonLoader('fabric', 'https://meta.fabricmc.net/v2/versions/loader', mc, lv);
}

async function installQuilt(mc, send = () => {}, version = null) {
  send({ text: `Instalando Quilt para ${mc}…` });
  const lv = version || (await loaderVersions(mc, 'quilt'))[0];
  if (!lv) throw new Error(`Quilt não suporta o Minecraft ${mc}.`);
  return installJsonLoader('quilt', 'https://meta.quiltmc.org/v3/versions/loader', mc, lv);
}

// Forge e NeoForge: baixam o instalador oficial e rodam --installClient
async function runInstaller(url, jar, mc, send, matchFn) {
  send({ text: 'Baixando instalador…' });
  await download(url, jar);

  const profiles = path.join(config.ROOT, 'launcher_profiles.json');
  if (!fs.existsSync(profiles)) fs.writeFileSync(profiles, JSON.stringify({ profiles: {} }));

  const java = await javaMgr.resolve(mc, send);
  send({ text: 'Executando instalador (pode demorar)…' });
  await new Promise((resolve, reject) => {
    const p = spawn(java.path, ['-jar', jar, '--installClient', config.ROOT], { cwd: config.ROOT });
    p.stdout.on('data', (d) => send({ log: d.toString() }));
    p.stderr.on('data', (d) => send({ log: d.toString() }));
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`Instalador falhou (código ${c}).`))));
  });

  const found = fs.readdirSync(path.join(config.ROOT, 'versions')).find(matchFn);
  if (!found) throw new Error('Loader instalado, mas a versão não foi encontrada.');
  return found;
}

async function installForge(mc, send = () => {}, version = null) {
  send({ text: `Procurando Forge para ${mc}…` });
  const fv = version || (await loaderVersions(mc, 'forge'))[0];
  if (!fv) throw new Error(`Forge não disponível para o Minecraft ${mc}.`);
  const full = `${mc}-${fv}`;
  const customId = await runInstaller(
    `https://maven.minecraftforge.net/net/minecraftforge/forge/${full}/forge-${full}-installer.jar`,
    path.join(config.dirs.cache, `forge-${full}-installer.jar`),
    mc, send,
    (d) => d.includes('forge') && d.includes(fv),
  );
  return { loaderVersion: fv, customId };
}

async function installNeoForge(mc, send = () => {}, version = null) {
  send({ text: `Procurando NeoForge para ${mc}…` });
  const v = version || (await loaderVersions(mc, 'neoforge'))[0];
  if (!v) throw new Error(`NeoForge não disponível para o Minecraft ${mc}.`);
  const customId = await runInstaller(
    `https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar`,
    path.join(config.dirs.cache, `neoforge-${v}-installer.jar`),
    mc, send,
    (d) => d.includes('neoforge') && d.includes(v),
  );
  return { loaderVersion: v, customId };
}

// version: versão específica do loader; sem ela, usa a mais nova
async function installLoader(loader, mc, send, version = null) {
  if (loader === 'fabric') return installFabric(mc, send, version);
  if (loader === 'quilt') return installQuilt(mc, send, version);
  if (loader === 'forge') return installForge(mc, send, version);
  if (loader === 'neoforge') return installNeoForge(mc, send, version);
  return { loaderVersion: null, customId: null };
}

module.exports = { mcVersions, mcVersionType, loaderVersions, installLoader };
