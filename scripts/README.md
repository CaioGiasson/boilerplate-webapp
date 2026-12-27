# Scripts — índice de comandos

Mapeamento `npm run …` → efeito. Setup geral: [`README.md`](../README.md). Guardrails: [`AGENTS.md`](../AGENTS.md).

**Legenda:** 🔴 destrutivo/mutante · 🟡 operador local · 🟢 seguro/dev · `--dry-run` lista sem mutar · `--confirm` executa mutação

## Desenvolvimento e build

| Comando                        | Efeito                                                                                                                  | Flags                                                           | Prod?              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------ |
| `npm run dev`                  | Prisma merge/generate + Next dev (Turbopack); porta `SERVER_PORT`                                                       | —                                                               | 🟢                 |
| `npm run demo`                 | App com dados de exemplo e serviços simulados, em memória; ignora o `.env` ([guia](../docs/operators/demo.md))          | `DEMO_PORT`                                                     | 🟡 recusa prod     |
| `npm run demo:screenshots`     | Prints das telas da demo em `demo-screenshots/`                                                                         | `--screens` · `--viewports` · `--themes` · `--locale` · `--out` | 🟡 recusa prod     |
| `npm run build`                | Build de produção                                                                                                       | —                                                               | 🟢                 |
| `npm run start`                | Servidor após build (porta `SERVER_PORT`)                                                                               | —                                                               | 🟢                 |
| `npm run lint`                 | ESLint                                                                                                                  | —                                                               | 🟢                 |
| `npm run typecheck`            | `tsc --noEmit` (app e testes)                                                                                           | —                                                               | 🟢                 |
| `npm run analyze`              | Serve o analisador de bundle do Next em `http://localhost:4000` (FE-05); `-- --output` só grava os arquivos             | —                                                               | 🟡 local           |
| `npm run check`                | Prettier write + ESLint                                                                                                 | —                                                               | 🟢                 |
| `npm test`                     | Jest                                                                                                                    | —                                                               | 🟢                 |
| `npm run prisma-merge`         | Merge `prisma/models/*.prisma`                                                                                          | —                                                               | 🟢                 |
| `npm run prisma:generate`      | Merge + `prisma generate`                                                                                               | —                                                               | 🟢                 |
| `npm run prisma:push`          | Sync schema → MongoDB                                                                                                   | —                                                               | 🔴 cuidado em prod |
| `npm run healthcheck`          | Valida env, Mongo, Spaces, JWT (Google opcional)                                                                        | —                                                               | 🟢                 |
| `npm run test-environment`     | Valida deps + integração real Brevo e Google OAuth                                                                      | —                                                               | 🟢                 |
| `npm run load:k6`              | Teste de carga k6 (list + login)                                                                                        | `BASE_URL`, `K6_*`                                              | 🟡 local/staging   |
| `npm run smoke:image`          | Confere a imagem de produção no ar, com cabeçalhos de proxy                                                             | —                                                               | 🟡 local           |
| `npm run smoke:vm -- <imagem>` | Ensaia o deploy na VM, com visitas contínuas: instalar, atualizar, voltar, atualização automática, migração e restaurar | —                                                               | 🟡 local           |
| `npm run smoke:multi-instance` | Smoke 2 processos (SCALE-04)                                                                                            | `BASE_URL_A/B`                                                  | 🟡 local           |

## MongoDB local

| Comando                         | Script                       | Efeito                                                                                                                              | Flags                                  | Prod?           |
| ------------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | --------------- |
| `npm run mongo:keyfile`         | `generate-mongo-keyfile.mjs` | Gera `secrets/mongo-keyfile` (gitignored)                                                                                           | —                                      | 🟢 local        |
| `npm run mongo:migrate-to-auth` | `mongo-migrate-to-auth.mjs`  | Cria/atualiza user admin no container Docker                                                                                        | —                                      | 🔴 local Docker |
| `npm run db:backup`             | `db-backup.mjs`              | Copia o banco para `backups/`; só lê ([guia](../docs/operators/backup.md))                                                          | `--out`                                | 🟢              |
| `npm run db:ensure-indexes`     | `ensure-indexes.mjs`         | Cria os índices TTL e parciais que o Prisma não declara; roda depois do `prisma:push` ([guia](../docs/operators/prisma-indexes.md)) | —                                      | 🟢 só cria      |
| `npm run db:migrate`            | `db-migrate.mjs`             | Migração de dados do projeto; o deploy a roda ([guia](../docs/operators/db-migrate.md))                                             | `--dry-run` · `--confirm` · `--online` | 🔴              |
| `npm run db:restore`            | `db-restore.mjs`             | Substitui as coleções pelas do arquivo                                                                                              | `--confirm=<banco>`                    | 🔴              |

## DigitalOcean Spaces

| Comando                        | Script                       | Efeito                                        | Flags                     | Prod? |
| ------------------------------ | ---------------------------- | --------------------------------------------- | ------------------------- | ----- |
| `npm run spaces:make-private`  | `migrate-spaces-private.mjs` | ACL `private` em objetos legados              | `--dry-run` · `--confirm` | 🔴    |
| `npm run spaces:migrate-keys`  | `migrate-spaces-keys.mjs`    | CopyObject + update Mongo + delete key antiga | `--dry-run` · `--confirm` | 🔴    |
| `npm run spaces:purge-orphans` | `purge-orphan-files.mjs`     | Alias → retention purge                       | `--dry-run` · `--confirm` | 🔴    |
| `npm run spaces:cors`          | `configure-spaces-cors.mjs`  | Libera no bucket o envio direto do navegador  | `--dry-run` · `--confirm` | 🔴    |

Doc migração de keys: [`docs/operators/spaces-key-migration.md`](../docs/operators/spaces-key-migration.md).

## Buscadores

| Comando            | Script         | Efeito                                                  | Flags                     | Prod? |
| ------------------ | -------------- | ------------------------------------------------------- | ------------------------- | ----- |
| `npm run indexnow` | `indexnow.mjs` | Avisa Bing, Yandex e outros sobre as páginas do sitemap | `--dry-run` · `--confirm` | 🔴    |

Guia: [`docs/operators/seo.md`](../docs/operators/seo.md).

## Cron / retenção

| Comando                           | Script                          | Efeito                                | Flags                     | Prod? |
| --------------------------------- | ------------------------------- | ------------------------------------- | ------------------------- | ----- |
| `npm run cron -- <job>`           | `cron/run.mjs`                  | Dispatcher de jobs                    | job args                  | varia |
| `npm run cron -- retention-purge` | `cron/jobs/retention-purge.mjs` | Purga dados/arquivos expirados (LGPD) | `--dry-run` · `--confirm` | 🔴    |
| `npm run cron:retention`          | idem                            | Atalho direto ao job retention        | `--dry-run` · `--confirm` | 🔴    |

Exemplo cron: `npm run cron -- retention-purge --dry-run`

## Backfills (Mongo)

| Comando                                    | Script                                 | Efeito                                        | Flags                     | Prod? |
| ------------------------------------------ | -------------------------------------- | --------------------------------------------- | ------------------------- | ----- |
| `npm run backfill-image-visibility`        | `backfill-image-visibility.mjs`        | Define `visibility: PUBLIC` onde ausente      | —                         | 🔴    |
| `npm run backfill:hide-from-global-mosaic` | `backfill-hide-from-global-mosaic.mjs` | Sync `hideFromGlobalMosaic` (DATA-04)         | —                         | 🔴    |
| `npm run nickname:backfill`                | `backfill-nickname-canonical.mjs`      | Normaliza nickname canonical                  | `--dry-run` · `--confirm` | 🔴    |
| `npm run files:backfill-thumbnails`        | `backfill-file-thumbnails.mjs`         | Gera thumbnail de arquivos publicados sem ele | `--dry-run` · `--confirm` | 🔴    |
| `npm run email:backfill-verified`          | `backfill-email-verified.mjs`          | Backfill `emailVerifiedAt`                    | —                         | 🔴    |

## Operador / debug (recusa produção)

Scripts com `refuseIfProduction()` — **não rodar no host de `next start`**.

| Comando                     | Script                  | Efeito                                        | Args          | Prod?          |
| --------------------------- | ----------------------- | --------------------------------------------- | ------------- | -------------- |
| `npm run list-users`        | `list-users.mjs`        | Lista 10 usuários recentes (e-mail mascarado) | —             | 🟡 recusa prod |
| `npm run test-email`        | `test-email.mjs`        | Smoke send Brevo                              | `recipient@…` | 🟡 recusa prod |
| `npm run unconfirm-account` | `unconfirm-account.mjs` | Reseta verificação de e-mail                  | `user@…`      | 🟡 recusa prod |

## Operador (exige `--confirm` em produção)

| Comando                         | Script                        | Efeito                                                                              | Args                                                                                                                              | Prod?                    |
| ------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `npm run change-user-password`  | `change-user-password.mjs`    | Define a senha de uma conta e revoga as sessões                                     | `<email>` · `NEW_PASSWORD` · `--confirm`                                                                                          | 🟡                       |
| `npm run change-user-role`      | `change-user-role.mjs`        | Define o papel USER/ADMIN de uma conta                                              | `<email> <USER\|ADMIN>` · `--confirm`                                                                                             | 🟡                       |
| `npm run promote-admin`         | `login-access.mjs`            | Cria a conta ou a promove a ADMIN                                                   | `<email>` · `--confirm`                                                                                                           | 🟡                       |
| `npm run restrict-login`        | `login-access.mjs`            | Liga ou desliga o login restrito                                                    | `<on\|off\|status>` · `--confirm`                                                                                                 | 🟡                       |
| `npm run user-allow`            | `login-access.mjs`            | Libera a pessoa para entrar com o login restrito                                    | `<email>` · `--confirm`                                                                                                           | 🟡                       |
| `npm run user-revoke`           | `login-access.mjs`            | Tira a liberação e encerra as sessões                                               | `<email>` · `--confirm`                                                                                                           | 🟡                       |
| `npm run user-role:backfill`    | `backfill-user-role.mjs`      | Grava role=USER onde o campo falta                                                  | `--dry-run` · `--confirm`                                                                                                         | 🔴                       |
| `npm run check:lockfile-native` | `check-lockfile-native.mjs`   | Confere se o lockfile lista os binários de Linux x64                                | —                                                                                                                                 | 🟢                       |
| `npm run pwa:icons`             | `generate-pwa-icons.mjs`      | Regera os ícones PWA de placeholder em `public/`                                    | —                                                                                                                                 | 🟢                       |
| `npm run init-project`          | `init-project.mjs`            | Renomeia o boilerplate para o sistema novo (dry-run sem `--confirm`)                | `--name` · `--slug` · `--privacy-officer` · `--privacy-email` · `--time-zone` · `--env` · `--mongo-port` · `--port` · `--confirm` | 🟡 recusa prod           |
| `npm run gen:module`            | `gen-module.mjs`              | Gera o CRUD de uma entidade em todas as camadas (dry-run sem `--confirm`)           | `<Nome>` · `--fields` · `--plural` · `--confirm`                                                                                  | 🟡 recusa prod           |
| `npm run two-factor:reset`      | `reset-user-two-factor.mjs`   | Remove o 2FA de uma conta (celular perdido) e revoga as sessões                     | `<email>` · `--confirm`                                                                                                           | 🟡 confirme a identidade |
| `npm run two-factor:key`        | `generate-two-factor-key.mjs` | Gera `TWO_FACTOR_ENCRYPTION_KEY` (cifra os segredos do 2FA); **faça backup**        | —                                                                                                                                 | 🟢                       |
| `npm run jobs:status`           | `jobs-status.mjs`             | Contagem da fila de jobs, últimos falhos e `--retry <id>` (sem payload na listagem) | `--retry <id>` · `--confirm`                                                                                                      | 🟢 leitura · 🟡 retry    |
| `npm run e2e:prepare`           | `e2e-prepare.mjs`             | Cria as coleções no banco E2E (`prisma db push`); recusa o banco do `DATABASE_URL`  | —                                                                                                                                 | 🟡 recusa prod           |
| `npm run seed:dev`              | `seed-dev.mjs`                | Cria admin e usuário de desenvolvimento (idempotente)                               | `SEED_PASSWORD` (opcional)                                                                                                        | 🟡 recusa prod           |
| `npm run vapid:keys`            | `generate-vapid-keys.mjs`     | Gera um par de chaves VAPID e imprime as variáveis                                  | —                                                                                                                                 | 🟢                       |
| `npm run toggle-feature-flag`   | `toggle-feature-flag.mjs`     | Alterna feature flag (insere registro novo)                                         | `<key>` · `--confirm`                                                                                                             | 🟡                       |

## Padrão dry-run / confirm

Scripts mutantes exigem **`--confirm`** ou **`--dry-run`**:

```bash
npm run spaces:migrate-keys -- --dry-run    # preview
npm run spaces:migrate-keys -- --confirm    # executa
```

Implementação compartilhada: `scripts/cron/lib/args.mjs`, `scripts/lib/operator.mjs`.

## Husky

| Comando           | Efeito                                                     |
| ----------------- | ---------------------------------------------------------- |
| `npm run prepare` | Instala hooks Husky (pre-commit: prettier via lint-staged) |

## Referências

- [`AGENTS.md`](../AGENTS.md) — bloco **Never**
- [`docs/operators/`](../docs/operators/) — runbooks detalhados
- [`docs/operators/database-pool.md`](../docs/operators/database-pool.md) — pool Prisma/Mongo (DATA-06)
- [`docs/operators/multi-instance-smoke.md`](../docs/operators/multi-instance-smoke.md) — SCALE-04
- [`tests/load/list-and-auth.k6.js`](../tests/load/list-and-auth.k6.js) — QA-03 k6 script
- [`tasks/lessons.md`](../tasks/lessons.md) — incidentes conhecidos
