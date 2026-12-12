// Java exigido por cada versão do Minecraft.
// A partir de 2026 o Minecraft usa numeração por ano (ex.: 26.3), que exige Java 25.
function requiredMajor(mc) {
  const [major, minor = 0, patch = 0] = String(mc).split('.').map(Number);
  if (major >= 26) return 25;
  if (minor <= 16) return 8;
  if (minor === 17) return 17;
  if (minor < 20 || (minor === 20 && patch < 5)) return 17;
  return 21;
}

module.exports = { requiredMajor };
