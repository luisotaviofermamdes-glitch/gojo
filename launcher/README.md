# Gojo Launcher

Launcher de Minecraft para PC (Electron). Versão **1.3.3** (conforme `package.json`). Estrutura e fluxo em [docs/architecture.md](docs/architecture.md).

## Recursos

1. **Login Microsoft** (janela oficial; sessão guardada criptografada).
2. **Modo demo oficial** (grátis, da Mojang) para testar sem comprar o jogo. Não há como jogar a versão completa sem uma conta que a possua.
3. **Minecraft Java**: baixa jogo, bibliotecas e assets direto da Mojang e o Java certo (Temurin) se faltar.
4. **Fabric e Forge**: instalados pelo launcher ao criar o perfil.
5. **Mods e packs** pelo Modrinth: mods (com dependências obrigatórias), resource packs, shaders e modpacks `.mrpack`.
6. **Bedrock** (Windows): verifica, instala (Microsoft Store) e inicia. Exige a licença da sua conta.
7. **RAM e Java**: memória mínima/máxima e versão preferida do Java (automática, 8, 17 ou 21).
8. Botões para abrir `.minecraft`, `mods`, `resourcepacks` e `saves`, e verificação do Minecraft Launcher oficial no Windows.

Configurações: `%APPDATA%\.gojo\config.json`. Instâncias: `%APPDATA%\.gojo\instances`.

## Otimização

- **Abertura rápida:** depois do primeiro jogo que inicia, as próximas aberturas pulam a checagem de hash de milhares de assets. Se falhar antes do jogo iniciar, o launcher verifica tudo e tenta de novo.
- **Correção no download:** o `minecraft-launcher-core` não esperava a checagem de bibliotecas, então arquivos corrompidos não eram baixados de novo. `tools/patch-mclc.js` corrige isso no `npm install`, e a versão está fixada em 3.18.2.
- **Java em cache:** detectado ao abrir o app.
- **JVM:** G1GC com pausas limitadas (200 ms). Não é o mesmo ganho de um cliente reescrito em Rust (como o Horizon).
- **Medição:** o log mostra o tempo de cada etapa (`[tempo]`).

## Rodar

```bash
cd launcher
npm install
npm start
npm test
```

## Baixar (Windows)

Sem login e sem Actions: [última versão](https://github.com/luisotaviofermamdes-glitch/gojo/releases/latest). Baixe o `Gojo-Launcher-Setup-<versão>.exe` em **Assets**.

O instalador não é assinado: o Windows pode mostrar um aviso de editor desconhecido. Escolha "Mais informações" e depois "Executar assim mesmo".

## Gerar instalador (Windows)

```bash
cd launcher
npm run dist
```

## Observações

- O modo demo é oficial, tem tempo limitado e não exige conta.
- O download automático do Java em Linux/macOS ainda não extrai `.tar.gz`: instale o Java pelo gerenciador de pacotes.
- Minecraft é marca da Mojang/Microsoft. Este projeto não é afiliado a eles.
