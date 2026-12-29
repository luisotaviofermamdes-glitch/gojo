const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = new Set([
  'settings:get', 'settings:set',
  'auth:status', 'auth:login', 'auth:logout', 'auth:login-elyby', 'auth:select', 'auth:remove', 'auth:create-local', 'skin:upload',
  'java:list', 'java:install', 'java:prepare',
  'mc:versions', 'profile:list', 'profile:create', 'profile:delete',
  'game:play',
  'modrinth:search', 'modrinth:install', 'mods:recommended', 'mod:upload', 'mod:list', 'mod:remove',
  'custom-mods:list', 'custom-mods:install',
  'server:add', 'server:remove', 'loader:versions',
  'folder:open', 'launcher:check', 'launcher:download', 'clients:open',
  'bedrock:status', 'bedrock:install', 'bedrock:launch',
  'bedrock:preview-status', 'bedrock:preview-launch', 'bedrock:preview', 'bedrock:server',
  'system:stats', 'backup:worlds', 'backup:list', 'backup:create', 'backup:open', 'backup:restore',
]);

contextBridge.exposeInMainWorld('gojo', {
  async call(channel, ...args) {
    if (!CHANNELS.has(channel)) throw new Error('Canal não permitido: ' + channel);
    const r = await ipcRenderer.invoke(channel, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.data;
  },
  onProgress(cb) {
    ipcRenderer.on('progress', (_e, payload) => cb(payload));
  },
});
