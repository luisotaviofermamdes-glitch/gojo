const fs = require('fs');
const path = require('path');
const config = require('../settings/config');
const game = require('../play/launch');
const modrinth = require('./modrinth');

const OWN_MODS = [
  {
    id: 'autotool',
    name: 'AutoTool',
    version: '1.0.0',
    file: 'AutoTool-1.0.0.jar',
    minecraft: '1.21.11',
    loader: 'fabric',
    description: 'Seleciona automaticamente a ferramenta mais eficiente na hotbar e mostra a durabilidade dos itens no HUD.',
    author: 'Criado para o Gojo',
    dependency: 'fabric-api',
  },
];

function list() {
  return OWN_MODS.map(({ id, name, version, minecraft, loader, description, author }) =>
    ({ id, name, version, minecraft, loader, description, author }));
}

async function install({ modId, profileId }, send) {
  const mod = OWN_MODS.find((item) => item.id === modId);
  if (!mod) throw new Error('Mod próprio não encontrado.');
  const profile = config.get().profiles.find((item) => item.id === profileId);
  if (!profile) throw new Error('Seleciona um perfil válido.');
  if (profile.loader !== mod.loader) throw new Error('O AutoTool precisa de um perfil Fabric.');
  if (profile.mc !== mod.minecraft) throw new Error('O AutoTool é compatível com Minecraft 1.21.11. Cria um perfil Fabric nessa versão.');
  const targetDir = path.join(game.instanceDir(profile), 'mods');
  fs.mkdirSync(targetDir, { recursive: true });

  send({ text: 'A instalar a dependência Fabric API…' });
  await modrinth.installProject({ projectId: mod.dependency, type: 'mod', profileId }, send);

  const source = path.join(__dirname, 'bundled', mod.file);
  if (!fs.existsSync(source)) throw new Error('O ficheiro do AutoTool não foi incluído nesta versão do Gojo.');
  const destination = path.join(targetDir, mod.file);
  if (fs.existsSync(destination)) throw new Error('O AutoTool já está instalado neste perfil.');
  fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  send({ text: 'AutoTool instalado no perfil ' + profile.name + '.', done: true });
  return { name: mod.name, profile: profile.name };
}

module.exports = { list, install };
