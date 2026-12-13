const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../settings/config');
const javaMgr = require('../java');
const { getJson, download, UA } = require('../downloads/http');

const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

async function mcVersions() {
  const m = await getJson(MANIFEST);
  return m.versions.filter((v) => v.type === 'release').map((v) => v.id);
}

// 3a. Fabric: baixa o perfil oficial do loader mais recente (estável)
async function installFabric(mc, send = () => {}) {
  send({ text: `Instalando Fabric para ${mc}…` });
  const loaders = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}`);
  const pick = loaders.find((l) => l.loader.stable) || loaders[0];
  if (!pick) throw new Error(`Fabric não suporta o Minecraft ${mc}.`);
  const lv = pick.loader.version;
  const id = `fabric-loader-${lv}-${mc}`;
  const profile = await getJson(`https://meta.fabricmc.net/v2/versions/loader/${mc}/${lv}/profile/json`);
  const dir = path.join(config.ROOT, 'versions', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(profile));
  return { loaderVersion: lv, customId: id };
}

// 3b. Forge: baixa o instalador oficial e roda --installClient
async function installForge(mc, send = () => {}) {
  send({ text: `Procurando Forge para ${mc}…` });
  const promos = (await getJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')).promos;
  const fv = promos[`${mc}-recommended`] || promos[`${mc}-latest`];
  if (!fv) throw new Error(`Forge não disponível para o Minecraft ${mc}.`);
  const jar = path.join(config.dirs.cache, `forge-${mc}-${fv}-installer.jar`);
  const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${mc}-${fv}/forge-${mc}-${fv}-installer.jar`;
  send({ text: `Baixando Forge ${fv}…` });
  await download(url, jar);

  const profiles = path.join(config.ROOT, 'launcher_profiles.json');
  if (!fs.existsSync(profiles)) fs.writeFileSync(profiles, JSON.stringify({ profiles: {} }));

  const java = await javaMgr.resolve(mc, send);
  send({ text: 'Executando instalador do Forge (pode demorar)…' });
  await new Promise((resolve, reject) => {
    const p = spawn(java.path, ['-jar', jar, '--installClient', config.ROOT], { cwd: config.ROOT });
    p.stdout.on('data', (d) => send({ log: d.toString() }));
    p.stderr.on('data', (d) => send({ log: d.toString() }));
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`Instalador do Forge falhou (código ${c}).`))));
  });

  const vdir = path.join(config.ROOT, 'versions');
  const customId = fs.readdirSync(vdir).find((d) => d.includes('forge') && d.includes(mc) && d.includes(fv));
  if (!customId) throw new Error('Forge instalado, mas a versão não foi encontrada.');
  return { loaderVersion: fv, customId };
}

// NeoForge: a versão começa com o número do Minecraft (1.21.1 -> 21.1.x; 26.1.2 -> 26.1.2.x)
const NEOFORGE_META = 'https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml';

async function installNeoForge(mc, send = () => {}) {
  send({ text: `Procurando NeoForge para ${mc}…` });
  const prefix = (mc.startsWith('1.') ? mc.slice(2) : mc) + '.';
  const res = await fetch(NEOFORGE_META, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Não consegui ler a lista do NeoForge (HTTP ${res.status}).`);
  const all = [...(await res.text()).matchAll(/<version>([^<]+)<\/version>/g)].map((m) => m[1]);
  // só versões estáveis (sem -beta); a lista vem em ordem crescente, então a última é a mais nova
  const match = all.filter((v) => v.startsWith(prefix) && !v.includes('-'));
  const v = match[match.length - 1];
  if (!v) throw new Error(`NeoForge não disponível para o Minecraft ${mc}.`);

  const jar = path.join(config.dirs.cache, `neoforge-${v}-installer.jar`);
  send({ text: `Baixando NeoForge ${v}…` });
  await download(`https://maven.neoforged.net/releases/net/neoforged/neoforge/${v}/neoforge-${v}-installer.jar`, jar);

  const profiles = path.join(config.ROOT, 'launcher_profiles.json');
  if (!fs.existsSync(profiles)) fs.writeFileSync(profiles, JSON.stringify({ profiles: {} }));

  const java = await javaMgr.resolve(mc, send);
  send({ text: 'Executando instalador do NeoForge (pode demorar)…' });
  await new Promise((resolve, reject) => {
    const p = spawn(java.path, ['-jar', jar, '--installClient', config.ROOT], { cwd: config.ROOT });
    p.stdout.on('data', (d) => send({ log: d.toString() }));
    p.stderr.on('data', (d) => send({ log: d.toString() }));
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`Instalador do NeoForge falhou (código ${c}).`))));
  });

  const vdir = path.join(config.ROOT, 'versions');
  const customId = fs.readdirSync(vdir).find((d) => d.includes('neoforge') && d.includes(v));
  if (!customId) throw new Error('NeoForge instalado, mas a versão não foi encontrada.');
  return { loaderVersion: v, customId };
}

async function installLoader(loader, mc, send) {
  if (loader === 'fabric') return installFabric(mc, send);
  if (loader === 'forge') return installForge(mc, send);
  if (loader === 'neoforge') return installNeoForge(mc, send);
  return { loaderVersion: null, customId: null };
}

module.exports = { mcVersions, installLoader };
