const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { app, shell } = require('electron');
const config = require('../settings/config');
const game = require('../play/launch');

const isWin = process.platform === 'win32';
const BEDROCK_PRODUCT = '9NBLGGH2JHXJ'; // Minecraft for Windows (Store)
const LAUNCHER_PACKAGE = 'Microsoft.4297127D64EC6'; // Minecraft Launcher (Store)

function ps(cmd) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', cmd], { timeout: 15000 }, (err, out) => resolve(err ? '' : out.trim()));
  });
}

// Pasta .minecraft oficial (a pasta do Gojo fica em %APPDATA%\.gojo)
function minecraftDir() {
  return path.join(app.getPath('appData'), isWin ? '.minecraft' : process.platform === 'darwin' ? 'minecraft' : '.minecraft');
}

// 5. Botões de pastas
async function openFolder(kind, profileId) {
  let dir;
  if (kind === 'minecraft') {
    dir = minecraftDir();
  } else {
    const p = config.get().profiles.find((x) => x.id === profileId);
    if (!p) throw new Error('Selecione um perfil.');
    dir = path.join(game.instanceDir(p), kind); // mods | resourcepacks | saves
  }
  fs.mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir);
  if (err) throw new Error(err);
  return dir;
}

// 6. Verifica se o Minecraft Launcher oficial está instalado (Windows)
async function officialLauncher() {
  if (!isWin) return { supported: false, installed: false };
  const exes = [
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Minecraft Launcher', 'MinecraftLauncher.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Minecraft Launcher', 'MinecraftLauncher.exe'),
  ];
  if (exes.some((p) => fs.existsSync(p))) return { supported: true, installed: true };
  const store = await ps(`(Get-AppxPackage -Name ${LAUNCHER_PACKAGE}).Version`);
  return { supported: true, installed: !!store };
}

function openOfficialDownload() {
  return shell.openExternal('https://www.minecraft.net/download');
}

// 5 (Bedrock): instalar / iniciar via Microsoft Store
async function bedrockStatus() {
  if (!isWin) return { supported: false, installed: false };
  const v = await ps('(Get-AppxPackage -Name Microsoft.MinecraftUWP).Version');
  return { supported: true, installed: !!v, version: v || null };
}
async function bedrockInstall() {
  if (!isWin) throw new Error('Bedrock para PC exige Windows.');
  if ((await bedrockStatus()).installed) return { installed: true };
  await new Promise((resolve, reject) => {
    execFile('winget.exe', ['install', '--id', BEDROCK_PRODUCT, '--exact', '--source', 'msstore', '--accept-source-agreements', '--accept-package-agreements'], { timeout: 1800000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error('WinGet: ' + (err.code === 'ENOENT' ? 'App Installer não encontrado.' : String(stderr || stdout || err.message).trim().slice(-2000))));
      else resolve();
    });
  });
  const status = await bedrockStatus();
  if (!status.installed) throw new Error('A instalação ainda não foi concluída. Verifique a conta Microsoft e tente novamente.');
  return status;
}
async function bedrockLaunch() {
  if (!isWin) throw new Error('Bedrock para PC exige Windows.');
  const status = await bedrockStatus();
  if (!status.installed) {
    try { await bedrockInstall(); }
    catch (err) {
      if (!(await bedrockStatus()).installed) throw err;
    }
  }
  return shell.openExternal('minecraft:');
}

async function bedrockPreviewStatus() {
  if (!isWin) return { supported: false, installed: false };
  const v = await ps('(Get-AppxPackage -Name Microsoft.MinecraftWindowsBeta).Version');
  return { supported: true, installed: !!v, version: v || null };
}
async function bedrockPreviewLaunch() {
  const status = await bedrockPreviewStatus();
  if (!status.installed) throw new Error('Instale o Minecraft Preview primeiro.');
  const id = await ps("(Get-StartApps | Where-Object { $_.AppID -like 'Microsoft.MinecraftWindowsBeta_*' } | Select-Object -First 1).AppID");
  if (!id || !/^Microsoft\.MinecraftWindowsBeta_[a-zA-Z0-9]+![a-zA-Z0-9.]+$/.test(id)) throw new Error('Atalho do Preview não encontrado.');
  return new Promise((resolve, reject) => {
    execFile('explorer.exe', ['shell:AppsFolder\\' + id], (err) => err && err.code !== 1 ? reject(err) : resolve());
  });
}

const CLIENT_DOWNLOADS = Object.freeze({
  lunar: 'https://www.lunarclient.com/download',
  badlion: 'https://www.badlion.net/minecraft-client',
  dawn: 'https://dawn.gg/',
  laby: 'https://laby.net/client',
  norisk: 'https://norisk.gg/',
  arctic: 'https://arcticlauncher.com/',
  prism: 'https://prismlauncher.org/download/',
  modrinth: 'https://modrinth.com/app',
  atlauncher: 'https://atlauncher.com/downloads',
  gdlauncher: 'https://gdlauncher.com/',
});

function openClientDownload(id) {
  const url = CLIENT_DOWNLOADS[String(id || '')];
  if (!url) throw new Error('Cliente não reconhecido.');
  return shell.openExternal(url);
}

module.exports = { openFolder, officialLauncher, openOfficialDownload, openClientDownload, bedrockStatus, bedrockInstall, bedrockLaunch, bedrockPreviewStatus, bedrockPreviewLaunch };
