const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const UA = 'GojoLauncher/0.2.0';

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return res.json();
}

// Grava por streaming para não manter bibliotecas inteiras na RAM.
// Isto reduz picos de memória em portáteis com 4 GB e evita ficheiros
// parcialmente escritos caso a ligação falhe.
async function download(url, dest, sha1) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const temp = `${dest}.part-${process.pid}-${Date.now()}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  if (!res.body) throw new Error(`Resposta sem conteúdo em ${url}`);

  const hash = sha1 ? crypto.createHash('sha1') : null;
  const meter = new Transform({
    transform(chunk, encoding, callback) {
      if (hash) hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(temp));
    if (hash) {
      const got = hash.digest('hex');
      if (got !== String(sha1).toLowerCase()) {
        throw new Error(`Hash inválido para ${path.basename(dest)}`);
      }
    }
    fs.renameSync(temp, dest);
    return dest;
  } catch (err) {
    try { fs.rmSync(temp, { force: true }); } catch { /* limpeza best-effort */ }
    throw err;
  }
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'perfil';

module.exports = { getJson, download, slug, UA };
