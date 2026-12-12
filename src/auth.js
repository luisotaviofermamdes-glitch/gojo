const crypto = require('crypto');
const { safeStorage } = require('electron');
const { Auth } = require('msmc');
const config = require('./config');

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

function logoutMicrosoft() {
  xbox = null;
  config.set({ msToken: null, accountMode: 'offline' });
}

// Perfil local com nickname (UUID offline determinístico)
function offlineAuth(name) {
  const h = crypto.createHash('md5').update('OfflinePlayer:' + name).digest();
  h[6] = (h[6] & 0x0f) | 0x30;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.toString('hex');
  const uuid = `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
  return { access_token: uuid, client_token: uuid, uuid, name, user_properties: '{}', meta: { type: 'mojang', demo: false } };
}

function validNick(n) { return /^[A-Za-z0-9_]{3,16}$/.test(n || ''); }

async function getAuthorization() {
  const cfg = config.get();
  if (cfg.accountMode === 'microsoft') {
    if (!xbox && !(await restoreMicrosoft())) throw new Error('Sessão Microsoft expirada. Faça login novamente.');
    const mc = await xbox.getMinecraft();
    return mc.mclc();
  }
  if (!validNick(cfg.nickname)) throw new Error('Nickname inválido (3–16 letras, números ou _).');
  return offlineAuth(cfg.nickname);
}

async function status() {
  const cfg = config.get();
  if (cfg.msToken && !xbox) await restoreMicrosoft();
  return {
    mode: cfg.accountMode,
    nickname: cfg.nickname,
    microsoft: !!xbox,
  };
}

module.exports = { loginMicrosoft, logoutMicrosoft, getAuthorization, status, validNick };
