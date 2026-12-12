const { safeStorage } = require('electron');
const { Auth } = require('msmc');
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

function logoutMicrosoft() {
  xbox = null;
  config.set({ msToken: null, accountMode: 'none' });
}


async function getAuthorization() {
  const cfg = config.get();
  if (cfg.accountMode === 'microsoft') {
    if (!xbox && !(await restoreMicrosoft())) throw new Error('Sessão Microsoft expirada. Faça login novamente.');
    const mc = await xbox.getMinecraft();
    return mc.mclc();
  }
  throw new Error('Entre com a conta Microsoft para jogar. Para testar sem conta, use o modo demo.');
}

async function status() {
  const cfg = config.get();
  if (cfg.msToken && !xbox) await restoreMicrosoft();
  return {
    mode: cfg.accountMode,
    microsoft: !!xbox,
  };
}

module.exports = { loginMicrosoft, logoutMicrosoft, getAuthorization, status };
