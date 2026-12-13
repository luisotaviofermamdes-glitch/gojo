const { app } = require('electron');
const fs = require('fs');
const path = require('path');

// Windows: %APPDATA%\.gojo  (Linux/macOS: equivalente em appData)
const ROOT = path.join(app.getPath('appData'), '.gojo');
const CONFIG_FILE = path.join(ROOT, 'config.json');

const DEFAULTS = {
  edition: 'java',          // 'java' | 'bedrock'
  accountMode: 'offline',    // 'offline' (perfil local) | 'microsoft'
  offlineUsername: 'GojoPlayer',
  ramMax: 2048,             // MB
  ramMin: 1024,             // MB
  javaPref: 'auto',         // 'auto' | '8' | '17' | '21'
  msToken: null,            // token Microsoft cifrado
  accounts: [],             // contas externas com tokens cifrados
  activeAccountId: 'offline',
  profiles: [],             // { id, name, mc, loader, loaderVersion, customId }
  lastProfile: null,
};

fs.mkdirSync(ROOT, { recursive: true });

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')) };
  } catch {
    return { ...DEFAULTS };
  }
}

let cache = load();

function get() { return cache; }

function set(patch) {
  cache = { ...cache, ...patch };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cache, null, 2));
  return cache;
}

const dirs = {
  root: ROOT,
  runtime: path.join(ROOT, 'runtime'),
  instances: path.join(ROOT, 'instances'),
  cache: path.join(ROOT, 'cache'),
};
Object.values(dirs).forEach((d) => fs.mkdirSync(d, { recursive: true }));

module.exports = { get, set, dirs, ROOT };
