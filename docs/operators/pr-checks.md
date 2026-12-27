# Conferir uma PR antes do merge

Nenhum workflow roda sozinho no GitHub: nem em PR, nem em push. Quem abre a PR roda as verificações na própria máquina e escreve o resultado no "Test plan". O único workflow é a [release](release.md), acionada à mão.

## O que rodar

Em toda PR com código, com o Node do `.nvmrc`:

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

Conforme o que mudou:

| A PR mexe em                                                                             | Rode também                                                                                              |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Tela, rota, login, sessão ou model                                                       | `npm run e2e:prepare` e `npm run e2e` ([guia](e2e.md))                                                   |
| Demo, dados de exemplo ou serviços simulados                                             | `npm run demo:screenshots` ([guia](demo.md))                                                             |
| `Dockerfile`, dependência de runtime, script de operador ou variável obrigatória         | a imagem, com `npm run smoke:image` ([guia](docker.md#conferir-a-imagem-no-ar))                          |
| `deploy/`, `docker-compose.app.yaml`, `scripts/db-migrate.mjs` ou `scripts/smoke-vm.mjs` | a imagem, com `npm run smoke:vm -- <imagem>` ([guia](vm.md#conferir-antes-de-publicar))                  |
| `package-lock.json`                                                                      | `npm run check:lockfile-native`, `npm audit --omit=dev` e a imagem, que instala as dependências em Linux |

A imagem pega o que os outros não veem: dependência de desenvolvimento usada em runtime, arquivo que faltou copiar no `Dockerfile` e URL do banco recusada pelo Prisma. A release a constrói e ensaia o deploy de novo antes de publicar, mas **não** roda lint, testes nem E2E.

**Merge só com tudo isso passando, sobre o último commit da PR.** O GitHub não impede o merge: a regra é de quem o faz. Leia o código de uma PR de fora antes de rodá-lo na sua máquina.

## Binários nativos no lockfile

O boilerplate usa pacotes com binários nativos (`sharp`, `@next/swc`, Tailwind `oxide`, `lightningcss`). A imagem de produção é Linux x64; o `package-lock.json` costuma ser gerado em Windows ou macOS. Se o lockfile **não listar** os binários opcionais de Linux, o `npm ci` não os instala, e o `next build` falha na imagem com um erro obscuro de módulo nativo.

`npm run check:lockfile-native` mostra o que falta. O teste `tests/scripts/lockfileNative.test.ts` faz a mesma checagem no `npm test`.

### Se faltar um binário

1. Regenere o lockfile com `npm install` (a partir de um `package-lock.json` limpo, se preciso) e confira de novo; consulte a documentação do npm sobre dependências opcionais por plataforma.
2. Se o lockfile estiver completo e o `npm ci` ainda não instalar o binário, instale à mão no `Dockerfile`: `npm ci --include=optional`, ou os pacotes baixados com `npm pack`. Use as versões do seu lockfile.

## Atualização de dependências

O Dependabot abre, por semana, no máximo uma PR com as versões menores e de correção do npm e outra com as actions do GitHub. Elas chegam **sem verificação nenhuma**: baixe a branch, rode as verificações acima e só então faça o merge.

Correção de segurança vem em PR à parte, mesmo em versão maior, se as _security updates_ estiverem ligadas no repositório.

Versão maior de pacote npm não vira PR: `npm outdated` lista as que existem, e cada uma sobe em PR própria, com as notas de versão lidas. Em espera:

- **Prisma**: a versão 7 não tem conector do MongoDB, e na 8 ele ainda é acesso antecipado e sem transações. A 6 não recebe correções desde 19/11/2026: acompanhe o `npm audit`. Quando a 8 ficar estável, vá da 6 direto para a 8, pelo [guia do MongoDB](https://www.prisma.io/docs/guides/upgrade-prisma-orm/mongodb).
- **TypeScript**: o `typescript-eslint` e o `ts-jest` ainda não aceitam a versão 7, e o `npm ci` falha.
