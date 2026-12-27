# CI e binários nativos

Workflow: `.github/workflows/ci.yml` (roda só em `pull_request`; check `CI / verify`).

## Por que existe a checagem do lockfile

O boilerplate usa pacotes com binários nativos (`sharp`, `@next/swc`, Tailwind `oxide`, `lightningcss`). O runner do CI é Linux x64; o `package-lock.json` costuma ser gerado em Windows ou macOS. Se o lockfile **não listar** os binários opcionais de Linux, o `npm ci` não os instala e o `next build` falha com um erro obscuro de módulo nativo.

O workflow roda `npm run check:lockfile-native` **antes** do `npm ci`: ele falha cedo, com a lista do que falta. O teste `tests/scripts/lockfileNative.test.ts` faz a mesma checagem no `npm test`.

## E2E

O workflow separado `E2E` (`.github/workflows/e2e.yml`) roda os testes Playwright com um Mongo em replica set. O merge também depende dele: ver [`e2e.md`](e2e.md).

## Imagem Docker

O workflow separado `Image` (`.github/workflows/image.yml`) constrói a imagem de produção, sobe com o Mongo pelo compose e roda `npm run smoke:image`. Pega o que o `verify` não vê: dependência de desenvolvimento usada em runtime, arquivo que faltou copiar no `Dockerfile` e URL do banco recusada pelo Prisma. Não faça o merge com ele vermelho: a imagem não iniciaria. Guia: [`docker.md`](docker.md).

O mesmo workflow ensaia o deploy na VM (`npm run smoke:vm`, [`vm.md`](vm.md)). O merge não publica nada: quem publica é a [release](release.md), acionada à mão, que repete o ensaio.

## Estado atual

O lockfile do boilerplate **já lista** os binários necessários (verificado). Por isso não há instalação à mão deles no CI. Instalar à mão só faz sentido se a checagem acima passar e o `npm ci` ainda assim não instalar o binário.

## Se o CI falhar por binário ausente

1. Rode `npm run check:lockfile-native` localmente. Se falhar, regenere o lockfile com `npm install` (a partir de um `package-lock.json` limpo, se preciso) e confira de novo; consulte a documentação do npm sobre dependências opcionais por plataforma.
2. Se o lockfile estiver completo e o `npm ci` ainda não instalar o binário, instale à mão: um script que baixa os pacotes com `npm pack`, `.npmrc` com `supportedArchitectures` e `optionalDependencies` em Linux, e o step `npm ci --include=optional` no workflow. Use as versões do seu lockfile.

## Onde roda

No `ubuntu-latest`, ou no que a variável de repositório `RUNNER` disser. [Runner próprio](self-hosted-runner.md) só em repositório privado.

## Atualização de dependências

O Dependabot abre, por semana, no máximo uma PR com as versões menores e de correção do npm e outra com as actions do GitHub. Com os checks verdes, faça o merge.

Correção de segurança vem em PR à parte, mesmo em versão maior, se as _security updates_ estiverem ligadas no repositório.

Versão maior de pacote npm não vira PR: `npm outdated` lista as que existem, e cada uma sobe em PR própria, com as notas de versão lidas. Em espera:

- **Prisma**: a versão 7 não tem conector do MongoDB, e na 8 ele ainda é acesso antecipado e sem transações. A 6 não recebe correções desde 19/11/2026: acompanhe o `npm audit`. Quando a 8 ficar estável, vá da 6 direto para a 8, pelo [guia do MongoDB](https://www.prisma.io/docs/guides/upgrade-prisma-orm/mongodb).
- **TypeScript**: o `typescript-eslint` e o `ts-jest` ainda não aceitam a versão 7, e o `npm ci` falha.

## Variáveis do workflow

O step `Build` define variáveis de ambiente falsas (sem segredos). Variável nova obrigatória no build entra aqui; as opcionais (`AI_PROVIDER`, `VAPID_*`) ficam desligadas por padrão.
