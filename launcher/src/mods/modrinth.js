const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const config = require('../settings/config');
const loaders = require('../profiles/loaders');
const game = require('../play/launch');
const { getJson, download } = require('../downloads/http');

const API = 'https://api.modrinth.com/v2';
const FOLDER = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaderpacks' };

// 4. Busca no Modrinth (mods, resource packs, shaders, modpacks)
async function search({ query, type, mc, loader }) {
  const facets = [[`project_type:${type}`]];
  if (mc) facets.push([`versions:${mc}`]);
  if (loader && loader !== 'vanilla' && (type === 'mod')) facets.push([`categories:${loader}`]);
  const url = `${API}/search?limit=20&query=${encodeURIComponent(query || '')}&facets=${encodeURIComponent(JSON.stringify(facets))}`;
  const r = await getJson(url);
  return r.hits.map((h) => ({
    id: h.project_id, title: h.title, description: h.description,
    author: h.author, downloads: h.downloads, icon: h.icon_url, type: h.project_type,
  }));
}

async function pickVersion(projectId, type, mc, loader) {
  const q = new URLSearchParams();
  if (type === 'mod' && loader && loader !== 'vanilla') q.set('loaders', JSON.stringify([loader]));
  if (mc && type !== 'modpack') q.set('game_versions', JSON.stringify([mc]));
  const versions = await getJson(`${API}/project/${projectId}/version?${q}`);
  if (!versions.length) throw new Error('Nenhuma versão compatível encontrada.');
  return versions[0];
}

async function installFile(version, destDir, seen, mc, loader) {
  const file = version.files.find((f) => f.primary) || version.files[0];
  await download(file.url, path.join(destDir, file.filename), file.hashes && file.hashes.sha1);
  // dependências obrigatórias (um nível)
  for (const dep of version.dependencies || []) {
    if (dep.dependency_type !== 'required' || !dep.project_id || seen.has(dep.project_id)) continue;
    seen.add(dep.project_id);
    try {
      const v = await pickVersion(dep.project_id, 'mod', mc, loader);
      await installFile(v, destDir, seen, mc, loader);
    } catch { /* dependência opcional não encontrada */ }
  }
  return file.filename;
}

async function installProject({ projectId, type, profileId }, send) {
  if (type === 'modpack') return installModpack(projectId, send);
  const profile = config.get().profiles.find((p) => p.id === profileId);
  if (!profile) throw new Error('Selecione um perfil.');
  const dir = path.join(game.instanceDir(profile), FOLDER[type]);
  send({ text: 'Baixando…' });
  const v = await pickVersion(projectId, type, profile.mc, profile.loader);
  const name = await installFile(v, dir, new Set([projectId]), profile.mc, profile.loader);
  send({ text: `Instalado: ${name}`, done: true });
  return name;
}

// 4b. Modpacks (.mrpack): cria um perfil novo com loader, mods e overrides
async function installModpack(projectId, send) {
  const v = await pickVersion(projectId, 'modpack');
  const file = v.files.find((f) => f.primary) || v.files[0];
  const pack = path.join(config.dirs.cache, file.filename);
  send({ text: 'Baixando modpack…' });
  await download(file.url, pack, file.hashes && file.hashes.sha1);

  const zip = new AdmZip(pack);
  const index = JSON.parse(zip.readAsText('modrinth.index.json'));
  const deps = index.dependencies;
  const mc = deps.minecraft;
  // loader e versão exatos que o modpack pede
  const pinned = { fabric: deps['fabric-loader'], quilt: deps['quilt-loader'], forge: deps.forge, neoforge: deps.neoforge };
  const loader = Object.keys(pinned).find((k) => pinned[k]) || null;
  if (!loader) throw new Error('Este modpack usa um loader não suportado.');

  const mcType = await loaders.mcVersionType(mc);
  const info = await loaders.installLoader(loader, mc, send, pinned[loader]);
  const profile = game.makeProfile({ name: index.name, mc, mcType, loader, ...info });
  const dir = game.instanceDir(profile);

  let n = 0;
  for (const f of index.files) {
    if (f.env && f.env.client === 'unsupported') continue;
    const dest = path.resolve(dir, f.path);
    if (!dest.startsWith(path.resolve(dir) + path.sep)) continue; // evita path traversal
    send({ text: `Baixando mods (${++n}/${index.files.length})…` });
    await download(f.downloads[0], dest, f.hashes && f.hashes.sha1);
  }
  for (const prefix of ['overrides/', 'client-overrides/']) {
    for (const e of zip.getEntries()) {
      if (e.isDirectory || !e.entryName.startsWith(prefix)) continue;
      const dest = path.resolve(dir, e.entryName.slice(prefix.length));
      if (!dest.startsWith(path.resolve(dir) + path.sep)) continue;
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, e.getData());
    }
  }
  const cfg = config.get();
  config.set({ profiles: [...cfg.profiles, profile], lastProfile: profile.id });
  send({ text: `Modpack "${index.name}" instalado como novo perfil.`, done: true });
  return profile;
}

// Pacote recomendado: cria um perfil Fabric novo e instala mods de desempenho
const RECOMMENDED = ['fabric-api', 'sodium', 'lithium', 'ferrite-core', 'modmenu'];

async function installRecommended(mc, send) {
  send({ text: `Criando perfil Fabric ${mc}…` });
  const mcType = await loaders.mcVersionType(mc);
  const info = await loaders.installLoader('fabric', mc, send);
  const profile = game.makeProfile({ name: `Fabric ${mc} (recomendado)`, mc, mcType, loader: 'fabric', ...info });
  const dir = path.join(game.instanceDir(profile), 'mods');
  const cfg = config.get();
  config.set({ profiles: [...cfg.profiles, profile], lastProfile: profile.id });

  const seen = new Set();
  const failed = [];
  for (const slug of RECOMMENDED) {
    send({ text: `Instalando ${slug}…` });
    try {
      const v = await pickVersion(slug, 'mod', mc, 'fabric');
      if (seen.has(v.project_id)) continue;
      seen.add(v.project_id);
      await installFile(v, dir, seen, mc, 'fabric');
    } catch {
      failed.push(slug); // sem versão para esta Minecraft: segue com os outros
    }
  }
  send({ text: failed.length ? `Pacote instalado (sem: ${failed.join(', ')}).` : 'Pacote recomendado instalado.', done: true });
  return { profile, failed };
}

module.exports = { search, installProject, installRecommended };
