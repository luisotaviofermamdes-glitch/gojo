const fs = require('fs');
const path = require('path');
const config = require('../settings/config');
const game = require('../play/launch');
const modrinth = require('./modrinth');
const http = require('../downloads/http');

const OWN_MODS = [
  {
    id: 'meteor-client',
    name: 'Meteor Client',
    version: '26.3-59',
    file: 'meteor-client-26.3-59.jar',
    minecraft: '26.3',
    loader: 'fabric',
    description: 'Cliente de utilidades Meteor para Minecraft 26.3. Requer Java 25 e Fabric Loader 0.19.5 ou superior.',
    author: 'Meteor Development',
  },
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
  if (mod.id === 'meteor-client') return installMeteor({ profileId }, send);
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


async function installMeteor({ profileId }, send) {
  const profile = config.get().profiles.find((item) => item.id === profileId);
  if (!profile) throw new Error('Seleciona um perfil válido.');
  if (profile.mc !== '26.3') throw new Error('O Meteor Client 26.3-59 só funciona no Minecraft 26.3.');
  if (profile.loader !== 'fabric') throw new Error('O Meteor Client precisa de um perfil Fabric.');
  const loaderVersion = String(profile.loaderVersion || '');
  const match = loaderVersion.match(/(\\d+)\\.(\\d+)\\.(\\d+)/);
  if (!match || [Number(match[1]), Number(match[2]), Number(match[3])].join('.') < '0.19.5') {
    const nums = match ? match.slice(1).map(Number) : [];
    const ok = nums.length === 3 && (nums[0] > 0 || (nums[0] === 0 && (nums[1] > 19 || (nums[1] === 19 && nums[2] >= 5))));
    if (!ok) throw new Error('Atualiza o Fabric Loader para a versão 0.19.5 ou superior.');
  }
  const targetDir = path.join(game.instanceDir(profile), 'mods');
  fs.mkdirSync(targetDir, { recursive: true });
  const file = 'meteor-client-26.3-59.jar';
  const destination = path.join(targetDir, file);
  if (fs.existsSync(destination)) throw new Error('O Meteor Client já está instalado neste perfil.');
  send({ text: 'A transferir Meteor Client 26.3-59…' });
  await http.download(
    'https://raw.githubusercontent.com/chukfinley/meteor-archive/main/meteor-client/meteor-client-26.3-59.jar',
    destination,
    '9be0f3f5c87affd4611c23c2a6c1f78b2ec9185a'
  );
  send({ text: 'Meteor Client instalado no perfil ' + profile.name + '.', done: true });
  return { name: 'Meteor Client 26.3-59', profile: profile.name };
}

module.exports = { list, install, installMeteor };
