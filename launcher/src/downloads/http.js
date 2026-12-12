const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UA = 'GojoLauncher/0.2.0';

async function getJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  return res.json();
}

async function download(url, dest, sha1) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} em ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha1) {
    const got = crypto.createHash('sha1').update(buf).digest('hex');
    if (got !== sha1) throw new Error(`Hash inválido para ${path.basename(dest)}`);
  }
  fs.writeFileSync(dest, buf);
  return dest;
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'perfil';

module.exports = { getJson, download, slug, UA };
