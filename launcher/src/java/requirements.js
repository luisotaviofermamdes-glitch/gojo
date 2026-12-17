// Java exigido por cada versão do Minecraft.
// A partir de 2026 o Minecraft usa numeração por ano (ex.: 26.3), que exige Java 25.
function requiredMajor(mc) {
  const id = String(mc || '');
  // Alpha, Beta e versões Classic antigas usam Java 8.
  if (/^[abc]\d/i.test(id) || /^rd-/i.test(id)) return 8;
  // Snapshots com identificador anual (ex.: 25w14a) seguem a geração Java da época.
  const snapshot = /^(\d{2})w/i.exec(id);
  if (snapshot) {
    const year = Number(snapshot[1]);
    if (year >= 26) return 25;
    if (year >= 24) return 21;
    if (year >= 22) return 17;
    return 8;
  }
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(id);
  if (!match) return 8;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3] || 0);
  if (major >= 26) return 25;
  if (major === 1 && minor <= 16) return 8;
  if (major === 1 && minor <= 20 && (minor < 20 || patch < 5)) return 17;
  return 21;
}


function selectedMajor(mc, preference = 'auto') {
  const minimum = requiredMajor(mc);
  if (preference === 'auto') return minimum;
  const preferred = Number(preference);
  if (!Number.isInteger(preferred) || preferred < 8) return minimum;
  // Uma preferência manual nunca pode ficar abaixo do Java exigido pelo Minecraft.
  return Math.max(minimum, preferred);
}

module.exports = { requiredMajor, selectedMajor };

