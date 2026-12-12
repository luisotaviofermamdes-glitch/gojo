# Gojo Launcher

Launcher de Minecraft para PC (Electron). Versão **0.3.0**.

## Recursos

1. **Login Microsoft**: entre com a conta que possui o Minecraft Java (sessão guardada criptografada).
2. **Modo demo oficial** (grátis, da Mojang) para testar sem comprar o jogo. Não há como jogar a versão completa sem uma conta que a possua.
3. **Minecraft Java**: baixa jogo, bibliotecas e assets direto da Mojang na primeira execução e baixa o Java certo (Temurin) se faltar.
3. **Fabric e Forge**: instala o loader pelo próprio launcher ao criar o perfil.
4. **Mods e packs** pelo Modrinth: mods (com dependências obrigatórias), resource packs, shaders e modpacks `.mrpack` (viram um perfil novo).
5. **Bedrock** (Windows): verifica, instala (Microsoft Store) e inicia. Exige a licença da sua conta.
6. **RAM e Java**: memória mínima/máxima e versão preferida do Java (automática, 8, 17 ou 21) aplicadas ao iniciar o jogo.
7. Seletor **Java / Bedrock**, atalho para o download oficial e verificação do Minecraft Launcher no Windows.
8. Botões para abrir `.minecraft`, `mods`, `resourcepacks` e `saves`.

Configurações ficam em `%APPDATA%\.gojo\config.json`; instâncias em `%APPDATA%\.gojo\instances`.

## Otimização

A JVM usa G1GC com pausas limitadas (200 ms) e flags que reduzem travadas. Não é o mesmo ganho de um cliente reescrito em Rust (como o Horizon): o launcher apenas ajusta a forma de rodar o Java.

## Rodar

```bash
npm install
npm start
```

## Gerar instalador (Windows)

```bash
npm run dist
```

## Estrutura

- `main.js` / `preload.js`: processo principal e ponte segura (IPC com lista de canais permitidos).
- `src/`: `auth`, `config`, `java`, `loaders` (Fabric/Forge), `game`, `modrinth`, `system` (pastas, Bedrock, launcher oficial).
- `renderer/`: interface.

## Observações

- O modo demo é oficial, tem tempo limitado e não exige conta. A versão completa exige a conta que comprou o Minecraft Java.
- O download do Java em Linux/macOS usa pacote `.tar.gz`, que ainda não é extraído automaticamente: nesses sistemas instale o Java pelo gerenciador de pacotes.
- Minecraft é marca da Mojang/Microsoft. Este projeto não é afiliado a eles.
