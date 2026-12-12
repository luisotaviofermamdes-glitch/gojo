// Aplica otimizações no minecraft-launcher-core 3.18.2 (versão fixada no package.json).
// - Checagem de assets/bibliotecas pode ser pulada quando o perfil já foi verificado (overrides.fastVerify).
// - Corrige: checkSum() é async, então "!this.checkSum(...)" nunca era verdadeiro (corrupção não era corrigida).
// Falha alto se o código mudar, para não aplicar patch errado.
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'node_modules', 'minecraft-launcher-core', 'components', 'handler.js');
if (!fs.existsSync(file)) { console.warn('[patch-mclc] minecraft-launcher-core não encontrado; pulando.'); process.exit(0); }

let s = fs.readFileSync(file, 'utf8');
if (s.includes('fastVerify')) { console.log('[patch-mclc] já aplicado.'); process.exit(0); }

const pairs = [
  [
    `if (!fs.existsSync(path.join(subAsset, hash)) || !await this.checkSum(hash, path.join(subAsset, hash))) {`,
    `if (!fs.existsSync(path.join(subAsset, hash)) || (!this.options.overrides.fastVerify && !await this.checkSum(hash, path.join(subAsset, hash)))) {`,
  ],
  [
    `if (!this.checkSum(library.downloads.artifact.sha1, path.join(jarPath, name))) await downloadLibrary(library)`,
    `if (!this.options.overrides.fastVerify && !await this.checkSum(library.downloads.artifact.sha1, path.join(jarPath, name))) await downloadLibrary(library)`,
  ],
];
for (const [a, b] of pairs) {
  const n = s.split(a).length - 1;
  if (n !== 1) { console.error('[patch-mclc] trecho não encontrado (versão diferente?):\n' + a); process.exit(1); }
  s = s.replace(a, () => b);
}
fs.writeFileSync(file, s);
console.log('[patch-mclc] aplicado.');
