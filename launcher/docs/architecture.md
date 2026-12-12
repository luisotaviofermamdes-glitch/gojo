# Arquitetura do Gojo Launcher

```
launcher/
  src/main.js        Processo principal: janela e ciclo de vida
  src/preload.js     Ponte segura: só expõe canais permitidos ao renderer
  src/ipc/           Handlers do processo principal (um canal por ação)
  src/settings/      Configurações em %APPDATA%\.gojo\config.json
  src/microsoft/     Login e sessão Microsoft
  src/java/          Detecção, instalação e versão exigida do Java
  src/downloads/     HTTP e downloads com verificação de SHA-1
  src/profiles/      Perfis e instalação de Fabric/Forge
  src/play/          Início do jogo: JVM, RAM e abertura rápida
  src/mods/          Busca e instalação pelo Modrinth
  src/shell/         Pastas, Minecraft Launcher oficial e Bedrock
  renderer/          Interface (HTML, CSS, JS)
  tools/             Scripts de manutenção (patch do minecraft-launcher-core)
  tests/             Testes (npm test)
  docs/              Documentação
```

Fluxo ao clicar em Jogar: renderer → `window.gojo.call` (preload, canal permitido) → `ipc/handlers` → `play/launch` → `java` e `microsoft` → `minecraft-launcher-core`.
