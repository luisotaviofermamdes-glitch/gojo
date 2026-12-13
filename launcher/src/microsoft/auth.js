const { safeStorage } = require('electron');
const { Auth } = require('msmc');
const crypto = require('crypto');
const config = require('../settings/config');

let xbox = null; // sessão Microsoft em memória

const enc = (s) => (safeStorage.isEncryptionAvailable()
  ? 'enc:' + safeStorage.encryptString(s).toString('base64') : 'raw:' + s);
const dec = (s) => (s.startsWith('enc:')
  ? safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')) : s.slice(4));

// 1. Login Microsoft (janela oficial de login da Microsoft)
async function loginMicrosoft() {
  const manager = new Auth('select_account');
  xbox = await manager.launch('electron');
  const mc = await xbox.getMinecraft();
  config.set({ accountMode: 'microsoft', msToken: enc(JSON.stringify(xbox.save())) });
  return { name: mc.profile.name, uuid: mc.profile.id };
}

async function restoreMicrosoft() {
  const saved = config.get().msToken;
  if (!saved) return null;
  try {
    xbox = await new Auth('select_account').refresh(JSON.parse(dec(saved)));
    const mc = await xbox.getMinecraft();
    config.set({ msToken: enc(JSON.stringify(xbox.save())) });
    return { name: mc.profile.name, uuid: mc.profile.id };
  } catch {
    xbox = null;
    config.set({ msToken: null });
    return null;
  }
}

function createOfflineAuthorization(username) {
  const name = String(username || '').trim();
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    throw new Error('O nickname local deve ter 3 a 16 caracteres: letras, números ou _.');
  }
  const digest = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest();
  digest[6] = (digest[6] & 0x0f) | 0x30;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.toString('hex');
  const uuid = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  return { access_token: '0', client_token: '', uuid, name, user_properties: '{}', meta: { type: 'mojang' } };
}

function logoutMicrosoft() {
  xbox = null;
  config.set({ msToken: null, accountMode: 'none' });
}


async function getAuthorization(mode = null) {
  const cfg = config.get();
  const selectedMode = mode || cfg.accountMode;
  if (selectedMode === 'offline') return createOfflineAuthorization(cfg.offlineUsername);
  if (selectedMode === 'microsoft') {
    if (!xbox && !(await restoreMicrosoft())) throw new Error('Sessão Microsoft expirada. Faça login novamente.');
    const mc = await xbox.getMinecraft();
    return mc.mclc();
  }
  throw new Error('Seleciona um Perfil Local ou inicia sessão com a Microsoft.');
}

async function status() {
  const cfg = config.get();
  if (cfg.msToken && !xbox) await restoreMicrosoft();
  return {
    mode: cfg.accountMode,
    microsoft: !!xbox,
    offline: cfg.accountMode === 'offline',
    username: cfg.offlineUsername,
  };
}

module.exports = { loginMicrosoft, logoutMicrosoft, getAuthorization, status, createOfflineAuthorization };
