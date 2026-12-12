const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../settings/config');
const javaMgr = require('../java');
const { getJson, download } = require('../downloads/http');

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

async function installLoader(loader, mc, send) {
  if (loader === 'fabric') return installFabric(mc, send);
  if (loader === 'forge') return installForge(mc, send);
  return { loaderVersion: null, customId: null };
}

module.exports = { mcVersions, installLoader };
