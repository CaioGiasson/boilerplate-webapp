# DevOps, Infraestrutura e Fluxo de Trabalho — App

## 1. Node.js e tooling

- **Node.js 24.24.0** — [`.nvmrc`](../../.nvmrc), `package.json` → `engines.node`.
- **Pre-commit** — Husky + lint-staged (Prettier + ESLint).
- **Antes de PR** — as verificações da [seção 2](#2-verificação-e-release) (obrigatórias).

## 2. Verificação e release

| Workflow                                                               | Gatilho      | O que faz                                                                      |
| ---------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------ |
| [`.github/workflows/release.yml`](../../.github/workflows/release.yml) | **Só à mão** | Constrói a imagem, ensaia o deploy e publica ([guia](../operators/release.md)) |

Nenhum workflow roda em PR ou push. Lint, typecheck, testes, build, E2E e imagem rodam na máquina de quem abre a PR: [`docs/operators/pr-checks.md`](../operators/pr-checks.md).

Branch **`homolog`** agrupa features para QA manual antes de merge em `main`. Não há branch `develop`.

**Política humana (CI-04):** todo merge em `main`/`homolog` via PR, com as verificações passando no último commit e o resultado escrito nela. O GitHub não impõe a regra.

## 3. Branches

| Branch                      | Uso                                                                     |
| --------------------------- | ----------------------------------------------------------------------- |
| `main`                      | Produção / integração estável                                           |
| `homolog`                   | QA integrado (servidor local ou ambiente de homologação)                |
| `feat/…`, `fix/…`, `docs/…` | Features a partir de `main`; PR para `main` ou agrupamento em `homolog` |

## 4. Commits

Prefixos [Conventional Commits](https://www.conventionalcommits.org/) com **mensagem em pt-BR**:

```
feat: adicionar rate limit em listagem de imagens
fix: corrigir filtro de soft delete sem deletedAt
docs: atualizar guidelines de arquitetura
test: cobrir toPublicUser contra vazamento de hash
ci: remover workflows de pull request
```

## 5. Infra local

- **MongoDB** — Docker Compose, porta host `MONGO_PORT` (padrão **27717**) (ver README).
- **Cron** — `npm run cron -- …` / jobs em [`scripts/cron/`](../../scripts/cron/); doc [`docs/operators/cron.md`](../operators/cron.md).
- **Healthcheck** — `npm run healthcheck` antes de subir em ambiente novo.
- **Graceful shutdown** — SIGTERM → termina requisições e job em andamento → `prisma.$disconnect` ([`docs/operators/graceful-shutdown.md`](../operators/graceful-shutdown.md)).

### Scripts operacionais

Índice completo: [`scripts/README.md`](../../scripts/README.md). Destrutivos exigem `--confirm`; preferir `--dry-run`.

## 6. Twelve-Factor (aplicável)

- Config via env; backing services substituíveis; logs em stdout (`LogManager`); startup rápido.

**Fora de escopo atual:** filas RabbitMQ/BullMQ (backlog REL-05), CDN (SCALE-03).
