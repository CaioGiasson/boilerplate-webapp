# Testes E2E (Playwright)

Jornadas de ponta a ponta contra o app **construído** e um MongoDB **só dos testes**. Complementam o Jest (que mocka o banco): aqui sobe o servidor de verdade, com cookies, CSRF, rate limit e Mongo reais.

> **Status:** os 18 casos passam no GitHub Actions (Mongo 7 em replica set + Chromium), executados pela primeira vez na PR #10. Rodar localmente ainda não foi exercitado por quem escreveu os testes.

## Rodar localmente

Pré-requisitos: um MongoDB em replica set (o `docker-compose.yaml` do repositório serve) e o `.env` preenchido.

```bash
npm run build                       # os testes usam o build de produção
npm run e2e:prepare                 # cria as coleções no banco "e2e" (prisma db push)
npx playwright install chromium     # uma vez (~150 MB); os projetos "ui" e "captcha" usam navegador
npm run e2e                         # sobe o servidor na porta 3100 e roda tudo
npx playwright test --project=api   # só a API, sem navegador
npx playwright show-report          # relatório HTML da última execução
```

- **Banco separado:** `E2E_DATABASE_URL`, ou o `DATABASE_URL` com o nome do banco trocado por `e2e`. `e2e:prepare` recusa o mesmo banco do `DATABASE_URL`. Os testes criam contas `e2e_*` e as apagam no fim; **nunca aponte para um banco com dados que importam.**
- **Porta:** `E2E_PORT` (padrão 3100). As duas seguintes ficam com os serviços simulados e com o app de captcha ligado. Com `reuseExistingServer` fora do CI, um servidor já rodando numa delas é reaproveitado.

## O que cobre

| Projeto   | Arquivo                        | Jornada                                                                                                                                                                                                                                                                     |
| --------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api`     | `e2e/api/auth.spec.ts`         | cadastro → verificação → perfil → logout → login; senha errada; e-mail repetido e senha fraca; CSRF (Origin alheia); `x-request-id`                                                                                                                                         |
| `api`     | `e2e/api/twoFactor.spec.ts`    | ativar 2FA (segredo cifrado no banco), login em duas etapas, replay do código, código de recuperação de uso único, desativar                                                                                                                                                |
| `api`     | `e2e/api/login-access.spec.ts` | login restrito pelos comandos, com o app no ar: ligar, liberar, revogar, último admin; conta criada por comando define a senha pelo e-mail                                                                                                                                  |
| `api`     | `e2e/api/data.spec.ts`         | contra o Mongo real: paginação keyset (busca `q` sem diferenciar caixa, `asc`/`desc`, página final), `limit`/`cursor` inválidos, audit log com filtro por ação, fila de jobs (claim atômico com 5 workers concorrentes, retomada de trava vencida, backoff, payload zerado) |
| `ui`      | `e2e/ui/login.spec.ts`         | login pelo formulário → home → perfil com a conta; senha errada; servidor fora do ar não desloga; rota protegida sem sessão                                                                                                                                                 |
| `ui`      | `e2e/ui/onboarding.spec.ts`    | cadastro pelo formulário e confirmação pelo link do e-mail; foto de perfil gravada e exibida; entrar com Google com e-mail novo, com conta já existente, com outra conta Google e com 2FA; desvincular o Google                                                             |
| `ui`      | `e2e/ui/csp.spec.ts`           | login, troca de foto, service worker, página offline e Swagger sem violação de CSP; origem fora da lista bloqueada                                                                                                                                                          |
| `api`     | `e2e/api/headers.spec.ts`      | uma CSP só por página, com o domínio de imagens lido ao iniciar; HSTS; exceção do Swagger                                                                                                                                                                                   |
| `api`     | `e2e/api/health.spec.ts`       | `/api/health*` responde a quem está na máquina; 404 através de proxy, de outro endereço e com cabeçalho forjado                                                                                                                                                             |
| `api`     | `e2e/api/billing.spec.ts`      | compra com cartão e Pix, aviso perdido, aviso repetido ao mesmo tempo, assinatura falsa, reembolso parcial e contestação; assinar, trocar de plano, cancelar, e exclusão da conta que para a renovação; tudo na Stripe simulada                                             |
| `ui`      | `e2e/ui/billing.spec.ts`       | comprar na loja, ver o espaço no perfil e reembolsar pelo admin; assinar e cancelar pelo portal                                                                                                                                                                             |
| `captcha` | `e2e/captcha/captcha.spec.ts`  | num segundo servidor, com o Turnstile ligado: cadastro, login e recuperação sem violar a CSP; script bloqueado; token ausente, inválido, repetido ou de outro formulário                                                                                                    |

O `data.spec.ts` importa o `JobRepository` de `src/` e o roda no banco `e2e`: é a verificação real das consultas que no Jest só são conferidas por mock.

Os textos vêm dos catálogos (`messagesByLocale.pt`), não de strings soltas: mudar um rótulo não quebra o teste.

## Como o ambiente de teste é montado

`playwright.config.ts` sobe `npm run start` com variáveis próprias:

- **Origem:** a base URL é `http://localhost:3100`, passada também como `APP_BASE_URL`. A checagem de CSRF compara essa variável com o `Origin`; abrir por outro endereço (`127.0.0.1`) faz toda mutação dar 403.
- `NODE_ENV=production` (é o `next start`), que recusa `EMAIL_PROVIDER=none`; por isso o provedor é o Brevo, com chave falsa.
- **Serviços simulados:** `scripts/fake-services.mjs` sobe na porta seguinte à do app (3101) e recebe e-mails, imagens e o login do Google; **nada sai para a internet**. É o mesmo servidor da [demo](demo.md); os e-mails recebidos estão em `/messages`.
- **Verificação de e-mail:** o caminho completo, pelo link do e-mail, está em `onboarding.spec.ts`. Os outros testes marcam a conta como verificada direto no banco (`markEmailVerified`).
- **2FA:** uma `TWO_FACTOR_ENCRYPTION_KEY` aleatória por execução; o TOTP é calculado no teste com o mesmo `src/utils/totp.ts`, a partir do segredo que o próprio endpoint de setup devolve.
- `JOBS_WORKER=off`: o worker de jobs não roda durante os testes.
- **Limite de tentativas:** é por IP (`ip:auth:<identificador>`). Cada conta de teste manda o seu IP em `x-forwarded-for` (o app lê o último endereço dele; o Next só o preenche quando falta), então os testes não dividem balde.

## CI

`.github/workflows/e2e.yml` (em `pull_request` e manual): Mongo 7 como replica set (as transações do Prisma exigem), `prisma generate`, `e2e:prepare`, build, Chromium com `--with-deps`, `npm run e2e`. No fim, `npm run demo:screenshots` prova que a [demo](demo.md) sobe num clone sem `.env`. Em falha, envia `playwright-report/` e `test-results/` como artefato (traces incluídos).

O job **não** é `continue-on-error`: falha vermelha na PR. O merge só acontece com `verify`, `e2e` e `image` verdes (regra do `AGENTS.md`, seguida por quem faz o merge). Para o GitHub impedir o merge, inclua os três nos checks exigidos da branch.

## Escrever um teste novo

- Conta única por teste (`newUser()`), sempre com o prefixo `e2e_`; limpeza no `afterAll` (`deleteE2eUsers`).
- Prefira o projeto `api` (rápido, sem navegador) para regra de negócio; reserve o `ui` para o que só existe no navegador (formulários, redirecionamentos).
- Não dependa de relógio: o TOTP só vale uma vez por passo de 30 s; para fluxos que repetem o código, use o código de recuperação ou espere o próximo passo.
- Não coloque segredo real no teste nem no `webServer.env`.

## Limites conhecidos

- O Google e o e-mail são simulados: o contrato com os provedores de verdade não é testado.
- Rodam com **um worker** (contas únicas e uma porta); o tempo total cresce linearmente.
- Os testes `ui` fixam o idioma `pt`.
