# Arquitetura — Boilerplate Webapp

Premissas técnicas para agentes de IA. Diagrama e regras de dependência: [`docs/architecture.md`](docs/architecture.md) (fonte do diagrama). Fatos de produto: [`CONTEXT.md`](CONTEXT.md). Decisões: [`docs/adr/`](docs/adr/README.md).

Snapshot: **2026-12-27**.

## Camadas e injeção de dependência

```
HTTP: app/api → controller → useCase → (services | repositories)
```

| Camada           | Pasta                           | Regra                                                                                                    |
| ---------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Rota Next        | `src/app/api/**/route.ts`       | Wrapper fino: chama o controller com `getDependencies()`                                                 |
| Controller       | `src/controllers/<Área>/`       | `X.controller.ts` + `routes/*.route.ts`: parse HTTP, Zod, auth, CSRF, rate limit, resposta               |
| Use case         | `src/useCases/*.usecase.ts`     | Regra de domínio; estende `UseCaseMasterPort` (`validate` + `execute`)                                   |
| Repository       | `src/repositories/`             | **Único** lugar com Prisma; recebe `Prisma.TransactionClient`                                            |
| Service          | `src/services/`                 | Integração externa (Spaces, Brevo, Google, Anthropic, OpenAI, Web Push) atrás de uma porta (`*.port.ts`) |
| Manager          | `src/managers/`                 | Utilitários de processo (db, log, cookies, settings, feature flags)                                      |
| Composition root | `src/container/dependencies.ts` | Instancia e injeta (`getDependencies()` com cache de módulo)                                             |

## Transações (ADR-003, ADR-007)

- `UseCaseMasterPort.run()` abre `$transaction` por padrão. Use case de **leitura** ou que **chama serviço externo** sobrescreve `get transactional() { return false }` (então `execute` recebe o client raiz).
- **Chamada externa nunca dentro de `$transaction`** (Spaces, IA, push): fases em `utils/workUnitPhases.ts` (`runStorageUploadThenTransaction`).
- Em conflito de escrita (P2034) a transação roda de novo, até 5 tentativas no total, e depois responde 409 `CONCURRENT_WRITE`. Por isso e-mail e outros efeitos externos vão em `injectables.afterCommit(...)`, que roda uma vez, depois do commit; chamada externa que precisa vir antes usa `runExternalCallThenTransaction`. Não engula erro de escrita dentro da transação: o Mongo já a cancelou. `tests/conventions/effectsAfterCommit.test.ts` confere os efeitos.
- Repository não chama `getPrismaClient()`/`new PrismaClient()` no meio de uma TX (lição "Root Prisma client fora da transação").
- Registros que precisam sobreviver ao rollback (ex.: `AiLog`) usam `runWithoutTransaction` por um recorder próprio.

## Bibliotecas

Next 16.5 (build de produção com Turbopack; `npm run analyze` abre o analisador do próprio Next) · React 19 · TypeScript strict · Tailwind 4 · Radix UI (`src/components/ui`) · `next-intl` 4 · Prisma 6 (MongoDB) · Zod · `jose` (JWT) · `argon2` · `sharp` · `ipaddr.js` · `openai` · `web-push` · `react-easy-crop` · AWS SDK v3 (S3/Spaces) · Jest 29 + `ts-jest` (jsdom por docblock) · ESLint 9 · Prettier · Husky + lint-staged. Node `24.24.0`.

## Variáveis de ambiente

Validadas no boot por `validateEnv()` (`src/config/env.ts`, chamada em `instrumentation-node.ts`). Exemplo comentado em `.env.example`.

- **Obrigatórias**: `DATABASE_URL`, `JWT_SECRET` (≥ 32, não o placeholder), `CACHE_LIFETIME_SECONDS`, `SPACES_*`, `ENVIRONMENT`
- **Sessão**: `JWT_ISSUER`, `JWT_AUDIENCE`, `JWT_TTL_SECONDS`
- **E-mail**: `EMAIL_PROVIDER`, `EMAIL_FROM`, `EMAIL_FROM_NAME`, `EMAIL_TIMEOUT_MS`, `BREVO_API_KEY`, `BREVO_SANDBOX`, `BREVO_API_BASE_URL` (demo e E2E)
- **Google**: `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `GOOGLE_OAUTH_TIMEOUT_MS`, `GOOGLE_OAUTH_FAKE_URL` (demo e E2E)
- **IA**: `AI_PROVIDER` (`none` ou lista ordenada de `anthropic`, `openai`), `ANTHROPIC_*` e `OPENAI_*` (`_API_KEY`, `_TEXT_MODEL`, `_MODEL_<FUNÇÃO>`, `_BASE_URL`), `AI_TIMEOUT_MS`, `AI_USER_DAILY_TOKENS`, `AI_LOG_RETENTION_DAYS`
- **Web Push**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (as três ou nenhuma), `WEB_PUSH_ALLOWED_HOSTS` (extra), `NOTIFICATION_RETENTION_DAYS`
- **2FA**: `TWO_FACTOR_ENCRYPTION_KEY` (32 bytes em base64; opcional, mas **inválida recusa o boot**)
- **Captcha**: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (as duas ou nenhuma), `TURNSTILE_FAKE_URL` (só E2E)
- **Compras**: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (as duas ou nenhuma; chave de teste recusada em produção), `STRIPE_FAKE_URL` (demo e E2E)
- **SEO e métricas**: `INDEXNOW_KEY`, `ANALYTICS_SCRIPT_URL` e `ANALYTICS_WEBSITE_ID` (as duas ou nenhuma)
- **Jobs**: `JOBS_WORKER` (`off` desliga), `JOBS_POLL_INTERVAL_MS`, `JOBS_SUCCEEDED_RETENTION_DAYS`, `JOBS_FAILED_RETENTION_DAYS`
- **Retenção**: `AUDIT_LOG_RETENTION_DAYS` (365), `AI_LOG_RETENTION_DAYS`, `NOTIFICATION_RETENTION_DAYS`
- **E2E**: `E2E_DATABASE_URL`, `E2E_PORT`
- **Compose**: `COMPOSE_PROJECT_NAME`, `MONGO_PORT`, `MONGO_DATABASE`, `MONGO_ROOT_*` (o `init-project` preenche por projeto) e `STORAGE_PORT` (perfil `storage`; troque à mão se dois projetos usarem). Lidas pelo Docker, não pelo app
- **Operação**: `HEALTHCHECK_TOKEN` (ou `HEALTH_TOKEN`), `SWAGGER_*`, `APP_BASE_URL`, `TRUSTED_PROXY`, `HSTS_INCLUDE_SUBDOMAINS`, `SERVER_PORT`, `SHUTDOWN_TIMEOUT_SECONDS`, `LOG_LEVEL`, `LOG_FORMAT`

## Rotas HTTP

Inventário completo por arquivo em [`requests/README.md`](requests/README.md); contrato em `docs/openapi.yaml`.

- **Auth**: `auth/{register,login,logout,me,impersonate}`, `auth/password/{forgot,reset}`, `auth/email/{verify/send,confirm}`, `auth/google/{ready,start,callback,complete-registration,link}`
- **Usuário**: `users/[id]` (+ `password`, `photo`, `settings`), `users/me` (+ `deletion`, `deletion/cancel`, `deletion/keep`, `email/change`, `export`, `sessions`, `sessions/[sessionId]`, `stats`), `nickname/[nickname]`
- **Arquivos**: `files/uploads`, `files/uploads/[id]`, `files/uploads/[id]/complete`
- **Admin**: `admin/users`, `admin/users/[id]/impersonation-token`, `admin/audit-events`, `admin/moderation/{cases,cases/[id],decisions}`
- **Moderação**: `moderation/reports`, `moderation/appeal` (GET/POST, sem sessão: a credencial é o link assinado, `appealToken.ts`)
- **Compras**: `purchases`, `purchases/checkout`, `purchases/[id]/refresh`, `admin/purchases`, `admin/purchases/[id]/refund`, `subscription`, `subscription/{checkout,portal,refresh}`, `webhooks/stripe` (sem sessão nem `Origin`: a credencial é a assinatura do corpo)
- **IA**: `ai/summaries` (SSE)
- **Notificações**: `notifications`, `notifications/read-all`, `notifications/[id]/read`
- **Push**: `push/vapid-public-key`, `push/subscriptions` (POST/DELETE), `push/test`
- **Auth (2FA)**: `auth/2fa/verify`, `users/me/2fa`, `users/me/2fa/{setup,enable,disable,recovery-codes}`, `users/me/google/unlink`
- **Sistema**: `ping` (sonda pública do navegador, fora de `/v1`), `version`, `examples` (404 em produção), `health`, `health/database`, `docs` (e o contrato em `/api/docs/openapi`)

Envelope: `ApiPresenter` (`success` + `message` + `data` / `success: false` + `code` + `requestId`, e `data` quando o erro traz). Erros por `AppError` (`src/errors`), tratados em `handleRoute`.

**Buscadores:** toda página nasce com `noindex` (layout de `[locale]`); as de `src/constants/publicPages.ts` se abrem com `buildPublicPageMetadata` (`src/lib/seo.ts`: canônico, `hreflang`, Open Graph) e entram no `sitemap.xml`. `robots.txt` e `sitemap.xml` são `force-dynamic`, e a origem vem sempre de `APP_BASE_URL`: sem `metadataBase`, que gravaria a do build. [`docs/operators/seo.md`](docs/operators/seo.md).

## Borda HTTP de conta e segurança

- **CSRF:** `assertSameOrigin` em toda rota que grava, menos o webhook assinado (`tests/conventions/sameOrigin.test.ts` confere cada uma). A origem esperada é a de `APP_BASE_URL` (`getPublicOrigin`), nunca a de `request.nextUrl` nem `x-forwarded-host`: atrás de proxy a URL da request é a interna. O boot exige a variável, com https, em builds de produção.
- **Rate limit:** em memória por processo (`rateLimit.middleware.ts`, `assertAuthRateLimit`), por IP (IPv6 por /64). O IP vem de `extractClientIp` (`src/utils/clientIp.ts`): cabeçalho de CDN só com `TRUSTED_PROXY`, senão o último endereço do `X-Forwarded-For` ([`docs/operators/reverse-proxy.md`](docs/operators/reverse-proxy.md)); N réplicas não são previstas; as limitações estão em [`docs/known-issues/scalability.md`](docs/known-issues/scalability.md) (ESC-01…ESC-10).
- **Captcha:** `assertCaptcha` (`captcha.middleware.ts`) em `register`, `login` e `password/forgot`, depois do limite e da validação do corpo; `CaptchaPort` com `TurnstileService`. A chave pública é lida na página, em tempo de execução, e a CSP só ganha a origem com ele ligado (`src/proxy.ts`).
- **Cookies:** `app-session` / `__Host-app-session`, `app-device`, `app-theme`, `app-locale`. Em produção o prefixo `__Host-` exige HTTPS.
- **Headers:** `src/config/securityHeaders.ts`. O `next.config.ts` põe em toda resposta `X-Frame-Options: DENY` e a CSP em modo de bloqueio, com valores gravados no **build**. O `src/proxy.ts` põe nas páginas a CSP e o HSTS lidos do ambiente a cada requisição, que valem mais (domínio das imagens, `HSTS_INCLUDE_SUBDOMAINS`). Origem de terceiro (script, API, imagem) entra em `cspDirectives`. Só `/api/docs` libera o CDN do Swagger. `/error.html` é a exceção (`SAMEORIGIN`, `frame-ancestors 'self'`) porque o `error-guard.js` a embute em iframe.
- **SSRF:** `RemoteFetch.service` (DNS conferido antes e na conexão, redirect manual, prazo único de 10 s para a cadeia) com `safeImageUrl` (`ipaddr.js`: só unicast público; `isBlockedHostname` recusa `localhost`, `*.local`, `*.internal`).
- **Health:** só loopback ou `HEALTHCHECK_TOKEN` (`healthAccess.ts`). Swagger só com flag + Basic.
- **Link de retorno e links de notificação:** `safeReturnUrl` e `safeInAppLink` (só caminho interno).
- **Paginação:** listas novas usam cursor (keyset `createdAt` + `id`) por `src/utils/pagination.ts`: `parsePageQuery` (`?cursor&limit&q&order`, limite 20 por padrão e 100 no máximo), `keysetWhere`/`keysetOrderBy` no repository (`take: limit + 1`) e `toPage` no use case. Resposta `{ items, pageInfo: { nextCursor, hasNext, limit } }`, sem total. Referência: `listAdminUsers` + `AdminUsersSection` (`DataTable` + `Pagination`). Notificações têm cursor próprio (`<ISO>_<id>`, contrato anterior, mantido).
- **Observabilidade:** `handleRoute` atribui um `requestId` (`x-request-id` de entrada válido ou UUID) que vai no header da resposta, no corpo dos erros e em todo log da requisição (`AsyncLocalStorage`, `src/lib/requestContext.ts`). `LogManager` emite JSON em produção (`LOG_FORMAT`). Destino externo de erros por `registerErrorReporter` (sem SDK embutido). [`docs/operators/observability.md`](docs/operators/observability.md).
- **2FA:** `src/utils/totp.ts` (RFC 6238, base32, códigos de recuperação), `twoFactorCrypto.ts` (AES-256-GCM do segredo), `twoFactorChallenge.ts` (JWT de 5 min com audiência própria). `LoginUser` devolve `two_factor_required` em conta com 2FA; `completeLogin` (`useCases/shared/`) abre a sessão e é compartilhada com `VerifyTwoFactorLogin`. Sem a chave, conta com 2FA responde 503 (falha fechada). [`docs/operators/two-factor.md`](docs/operators/two-factor.md).
- **Auditoria:** `AuditEventRepository.record` (append-only, nunca lança) é chamado nos use cases de ações sensíveis e nos scripts de operador (`scripts/lib/audit.mjs`); `ip` e `requestId` vêm do `AsyncLocalStorage` da requisição. Lista só para ADMIN em `GET /api/v1/admin/audit-events`. [`docs/operators/audit-log.md`](docs/operators/audit-log.md).
- **Resiliência:** `circuitBreaker` + `retryWithJitter` (Brevo, Spaces, Anthropic, OpenAI); `idempotency.ts`.

## Upload e Spaces

`SPACES_ENDPOINT` é um host ou, só fora de produção, uma origem `http://` local (chave em `/bucket/chave`): regra única em `src/config/storageEndpoint.cjs`, usada pelo app e pelos scripts.

Rota que recebe arquivo lê o corpo dentro de `withUploadSlot` (2 por pessoa e 4 por processo ao mesmo tempo; o excedente recebe 429).

`FileManager` → `SharpImageProcessor` → `Storage.service`. Chave `{ownerId}/{categoria}/{hash}.webp` e `.thumb.webp`. Fases storage/Mongo fora da TX (ADR-007). Exclusão e `retention-purge` apagam as duas chaves; arquivo sem `thumbnailKey` é legado e segue funcionando. `npm run files:backfill-thumbnails` gera os que faltam. [`docs/operators/images.md`](docs/operators/images.md).

**Envio direto** (PDF e MP4, `src/constants/directUpload.ts`):

- `POST /api/v1/files/uploads` cria o `File` `pending`, que reserva a cota por 1 h, e devolve uma URL assinada de PUT para `pending/{chave}`.
- `POST …/{id}/complete` confere tamanho e primeiros bytes, copia para a chave final com a ETag conferida (`copyIfUnchanged`) e publica, ou apaga e marca `orphan`. A URL de envio nunca grava na chave final.
- `DELETE …/{id}` desiste e devolve a reserva.
- No navegador: `uploadFile` (`src/lib/files-client.ts`), que espera o `Retry-After` no 429, e a fila `UploadQueue` (`src/lib/uploadQueue.ts`), com `UPLOADS_PER_USER` por vez.
- CORS do bucket: `npm run spaces:cors`; a CSP libera a origem do bucket em `connect-src`. [`docs/operators/direct-upload.md`](docs/operators/direct-upload.md).

## IA

`AIService` (fachada `AiPort`) → `generateWithFallback` → `AnthropicService` / `OpenAIService` (`AiVendorPort`), na ordem de `AI_PROVIDER`. Métodos: `generateText`, `summarize`, `generateTitle`, `classify`. Decisão: ADR-012; uso: [`docs/operators/ai.md`](docs/operators/ai.md).

- Toda chamada: fornecedor configurado **e** `ai_enabled` ligada → cota da pessoa → fornecedor (ou o seguinte, se ele cair) → `AiLog` fora da TX. Log do app: fornecedor, modelo, tokens e tempo, nunca a conversa.
- Entrada limitada a 20 000 caracteres; regras vão como mensagem de sistema e o texto do usuário, cercado, à parte.
- Use cases `transactional = false` (exemplo: `summarizeText`).
- Em partes (SSE): `POST /api/v1/ai/summaries` → `eventStreamResponse`, lido por `readEventStream`; sem nova tentativa depois do primeiro trecho, e a geração para quando a pessoa sai.

## PWA, atualização e erro no cliente

Ver `CONTEXT.md` (produto) e [`docs/operators/pwa.md`](docs/operators/pwa.md). `ErrorGuardScript` carrega `public/error-guard.js` (intercepta `ChunkLoadError` e a tela padrão do Next e abre `/error.html`); `global-error.tsx` e `AppErrorScreen` usam os catálogos `error.*`.

## Notificações e push

`CreateNotification` grava (fora de TX) e depois chama `WebPushService.sendToUser`. Falha de push é logada e engolida; assinatura 404/410 é removida. Payload ≤ 4 KB (texto cortado). Opt-in por aparelho (`PushSubscription`, até 10). O `endpoint` só é aceito em serviço de push conhecido (FCM, Mozilla, Windows, Apple; `WEB_PUSH_ALLOWED_HOSTS` acrescenta) — o servidor faz POST nele, então host livre seria SSRF. ADR-015, [`docs/operators/web-push.md`](docs/operators/web-push.md).

## Jobs e operação

**Jobs em background:** fila no Mongo, consumida pelo worker (`src/jobs/worker.ts`) no próprio processo web. Guia: [`docs/operators/jobs.md`](docs/operators/jobs.md).

- `JobRepository.enqueue` na transação do use case (outbox); `claimNext` atômico; entrega ao menos uma vez.
- Nova tentativa com espera de 30 s a 1 h, `maxAttempts` 5; `PostponeJob` adia sem contar tentativa. A trava de 60 s é renovada enquanto o job roda, e o job de um worker morto é retomado.
- Uma execução por tipo em cada instância, ou o que `JOB_LIMITS` disser.
- Catálogo em `src/jobs/types.ts`, handlers em `src/jobs/registry.ts` (`email.send`), tarefas periódicas em `buildPeriodicJobs` (`billing.sweep`, só com a Stripe ligada; registro único em `Job`, um executor por vez).
- `registerNodeInstrumentation` liga o worker (`JOBS_WORKER=off` desliga). `src/lib/gracefulShutdown.ts` espera requisições e job por até `SHUTDOWN_TIMEOUT_SECONDS`; exige `NEXT_MANUAL_SIG_HANDLE`, já na imagem e no `npm start`.
- O payload é zerado ao concluir.

**Limpeza:** `npm run cron -- retention-purge --dry-run|--confirm` (`scripts/cron/jobs/retention-purge.mjs`): envios diretos não confirmados (1 d), órfãos de Spaces (7 d), `SessionEvent`/`ActiveSession` vencidos, contas em quarentena > 30 d (anonimiza + apaga objetos + `AiLog`, `Notification`, `PushSubscription`), `AiLog` > 90 d, `Notification` > 180 d, `AuditEvent` > 365 d (e zera o IP dos eventos de contas purgadas), `Job` concluído > 7 d e falho > 30 d. Manifesto de CronJob em `deploy/cron/`. Backup manual do banco: `db:backup` e `db:restore` ([`docs/operators/backup.md`](docs/operators/backup.md)). Scripts de operador: `scripts/README.md`.

## Imagem Docker

`Dockerfile` multi-stage (`node:24.24.0-bookworm-slim`), sem `output: standalone` (os scripts de operador e o cron rodam na mesma imagem), `CMD` com `node` direto (graceful shutdown), usuário `node`, healthcheck em `/api/ping`. `docker-compose.app.yaml` sobe app + Mongo sobre o `docker-compose.yaml`. [`docs/operators/docker.md`](docs/operators/docker.md). Deploy ([ADR-016](docs/adr/016-blue-green-deploy.md)): `release.yml`, à mão, numera e publica a imagem no GHCR; a VM a instala com `deploy/vm/app.sh`, sozinha se o timer estiver ligado. Dois slots (`app-a`, `app-b`) atrás do nginx da VM, testados por `/api/ready` antes da troca. Scripts iguais em todos os projetos; o que muda fica em `deploy/vm/project.sh` e no `.env`. Guias: `docs/operators/vm.md`, `release.md` e `replicate-deploy.md`.

## Testes e CI

**E2E:** Playwright em `e2e/` (projetos `api` e `ui`), contra `npm run start` e um banco `e2e` separado (`npm run e2e:prepare`, depois `npm run e2e`); workflow `.github/workflows/e2e.yml` com Mongo 7 em replica set. [`docs/operators/e2e.md`](docs/operators/e2e.md).

`tests/` espelha `src/`. Componentes e hooks com `@jest-environment jsdom` e `tests/helpers/renderInJsdom.tsx` (sem Testing Library). `tests/i18n/catalogParity.test.ts` exige as mesmas chaves em pt/en/es. `tests/conventions/` confere as regras do repositório, uma por arquivo.

**CI** (só em `pull_request`, [`docs/operators/ci.md`](docs/operators/ci.md)):

- `.github/workflows/ci.yml`: `check:lockfile-native`, `npm ci`, `npm audit --omit=dev` (só informa), `prisma:generate`, lint, typecheck, test, build.
- `.github/workflows/image.yml`: constrói a imagem Docker, sobe com o Mongo e roda `npm run smoke:image`.

## Como manter este arquivo

Mude camada, biblioteca, pipeline de upload, env, rota ou mecanismo de PWA/push/IA → ajuste a seção afetada, a lista de rotas **e** `docs/openapi.yaml`, e a data do snapshot.
