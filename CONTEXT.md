# Contexto do produto — Boilerplate Webapp

Fatos do produto para agentes de IA. **Leia o arquivo da área antes de refinar uma issue** e **atualize-o na mesma entrega** (regra em [`AGENTS.md`](AGENTS.md#arquivos-de-contexto)). Este arquivo diz **o que o app é e faz hoje**; o **processo** está em `AGENTS.md` e as **decisões** em `docs/adr/`.

| Arquivo                                              | Assunto                                                                                    |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [`CONTEXT.md`](CONTEXT.md)                           | Este arquivo: papéis, conta, sessão, settings, integrações opcionais, o que está em aberto |
| [`CONTEXT-ARCHITECTURE.md`](CONTEXT-ARCHITECTURE.md) | Camadas, transações, bibliotecas, rotas, env, upload, IA, PWA, push                        |
| [`CONTEXT-CODE.md`](CONTEXT-CODE.md)                 | Inventário: use cases, repositories, services, managers, controllers, scripts              |
| [`CONTEXT-ENTITIES.md`](CONTEXT-ENTITIES.md)         | Models Prisma, relações e invariantes de persistência                                      |
| [`CONTEXT-DS.md`](CONTEXT-DS.md)                     | Design system: componentes, props e catálogo `/ds-components`                              |

Contrato HTTP campo a campo: [`docs/openapi.yaml`](docs/openapi.yaml) e `requests/`. Diagrama de camadas: [`docs/architecture.md`](docs/architecture.md). Glossário: [`docs/glossary.md`](docs/glossary.md). Operação: `docs/operators/`.

Snapshot: **2026-12-25**. Versão do app (`package.json`, `GET /api/v1/version`, atualização forçada do PWA): **0.1.0**.

## O que o produto é

Um **starter** Next.js 16 (App Router) com autenticação completa, perfil, configurações, armazenamento de imagens, e-mail transacional, design system e arquitetura em camadas — **sem regras de negócio de um domínio específico**. Quem o usa acrescenta o domínio por cima. Idiomas: pt, en, es (`next-intl`).

## Papéis

- **Visitante** — sem sessão: landing, cadastro, login, recuperação de senha, termos/privacidade.
- **Usuário (`User.role = USER`)** — conta ativa. Conta anterior ao campo `role` (ausente) conta como `USER`.
- **Admin (`User.role = ADMIN`)** — acessa `/admin` (abas **Usuários**, com e-mail mascarado e busca por apelido, **Auditoria**, somente leitura, **Moderação** e **Compras**, se ligadas) e gera link de acesso (impersonamento) para um usuário comum. Ações sensíveis de conta, admin e operador ficam na trilha `AuditEvent` ([`docs/operators/audit-log.md`](docs/operators/audit-log.md)). **Admin só nasce por comando:** `npm run promote-admin -- <email>`, que cria a conta se faltar, ou `npm run change-user-role` (`--confirm` em produção). Não pode impersonar a si mesmo nem outro admin. Detalhes: [ADR-013](docs/adr/013-admin-role-and-impersonation.md), [`docs/operators/admin.md`](docs/operators/admin.md).

## Conta

- **Cadastro:** nickname, e-mail, senha, data de nascimento, aceite de termos e privacidade. Idade mínima conforme `ageGate.ts` (UTC); data guardada em `User.dateOfBirth` e **não** exposta no DTO público.
- **Senha:** 8–128 caracteres e ao menos 3 entre minúscula, maiúscula, dígito e símbolo (`passwordPolicy.ts`). Hash `argon2`. Operador: `npm run change-user-password`.
- **Nickname:** normalizado e único (`canonicalizeNickname`/`normalizeNickname`, `utils/nickname.ts`).
- **E-mail:** desafios `verify`, `change_old`, `change_new` e `password_reset` (código de 8 caracteres, TTL de 1 h, guardado como SHA-256). O DTO expõe `emailChallenge: none | verify | change_old | change_new`. Todo e-mail sai em HTML e texto, no idioma da pessoa, com a marca de `src/constants/emailBrand.ts`.
- **Google OAuth (opcional):** Authorization Code; acha a conta pelo e-mail e só abre se o identificador da conta Google (`googleSub`) é o do vínculo; vínculo automático quando a conta e o Google confirmaram o mesmo endereço; nos outros casos, com 2FA ou com troca de e-mail em andamento, `pending_link` exige a senha (e o segundo fator, se ligado). O vínculo avisa por e-mail quando a conta tem o endereço confirmado. Desvincular fica no perfil e pede a senha; depois disso o vínculo não volta sozinho. Conta em exclusão, ou sem senha, que o Google não abriria vai para o login com senha (ADR-010). Só aparece com `GOOGLE_OAUTH_*` completos.
- **Sessão:** JWT em cookie `HttpOnly` (`app-session`, `__Host-app-session` em HTTPS), TTL padrão 7 dias, `jti` registrado em `ActiveSession`; logout/revogação grava `SessionEvent`. Trocar ou redefinir a senha e pedir a exclusão da conta gravam `User.sessionsRevokedAt`, que derruba as sessões e os desafios de 2FA emitidos antes; "sair das outras" revoga cada sessão pelo `jti`. Na tela, só 401 e 403 de `/auth/me` encerram a sessão (`AuthProvider`): em outra falha a pessoa continua e a consulta se repete; ao voltar para a aba, a sessão é conferida de novo. Dispositivos listados no perfil com navegador e sistema (`describeDevice`); novo dispositivo dispara e-mail de aviso. ADR-001.
- **2FA (TOTP, opcional):** só liga com `TWO_FACTOR_ENCRYPTION_KEY`. A conta com senha ativa no perfil (segredo cifrado, 10 códigos de recuperação mostrados uma vez); no login, a senha certa devolve um `challengeToken` (5 min, sem sessão) e `POST /auth/2fa/verify` abre a sessão. Não cobre o login com Google. Celular perdido: `npm run two-factor:reset`. [`docs/operators/two-factor.md`](docs/operators/two-factor.md).
- **Captcha (Turnstile, opcional):** com as chaves, cadastro, login e recuperação de senha exigem `captchaToken`; sem resposta da Cloudflare, 503. [`docs/operators/captcha.md`](docs/operators/captcha.md).
- **Login restrito (opcional, desligado):** `npm run restrict-login -- on` grava a flag `login_restricted`, lida sem cache a cada login. Só entram admins e contas com `User.loginAllowedAt` (`npm run user-allow` / `user-revoke`), o cadastro fecha e as sessões dos demais acabam. A regra é `canSignIn` (`useCases/shared/loginRestriction.ts`); fluxo novo que abre sessão precisa chamá-la. [`docs/operators/login-access.md`](docs/operators/login-access.md).
- **Sessão de impersonamento:** 10 minutos, sem renovação, nunca vira `ActiveSession`; rotas destrutivas/de conta respondem 403 (`assertNotImpersonation`). Faixa vermelha no topo com o alvo e o tempo restante.
- **Conta banida (`User.bannedAt`):** não entra por nenhum caminho; quem prova a identidade vai para `/appeal`, com o motivo e o recurso. Vale mesmo com a moderação desligada.
- **Exclusão de conta:** quarentena de **30 dias** (`ACCOUNT_DELETION_QUARANTINE_DAYS`), com cancelar/manter ao entrar; depois o `retention-purge` anonimiza e apaga os objetos. [`docs/operators/account-deletion.md`](docs/operators/account-deletion.md).
- **Exportação LGPD:** `GET /api/v1/users/me/export` devolve perfil público, arquivos, notificações, **contagem/data** dos aparelhos de push (nunca endpoint ou chaves) e as chamadas de IA do titular.

## Settings do usuário

Aceitas em `PATCH /api/v1/users/{id}/settings`, **uma chave por vez**: `darkMode` (boolean) e `language` (`pt` | `en` | `es`). Tema e idioma também ficam em cookies (`app-theme`, `app-locale`). Chave nova entra em `Settings.manager.ts` com validação.

## Armazenamento e cota

Bucket DigitalOcean Spaces **privado**; leitura por URL assinada (ADR-002).

- **Imagens:** WebP, avatar quadrado de 512 px, galeria até 1600 px, thumbnail de 200 px. Recusa SVG e imagens com mais de 40 milhões de pixels. Foto de perfil: recorte no navegador e envio de até 3 MB. [`docs/operators/images.md`](docs/operators/images.md).
- **PDF (50 MB) e MP4 (200 MB):** vão direto do navegador ao bucket, um a um (`uploadFile`) ou em fila (`FileUploader`). Prontos para uso; nenhuma tela do boilerplate os usa. [`docs/operators/direct-upload.md`](docs/operators/direct-upload.md).
- **Cota por usuário:** 1 GiB mais o espaço comprado e o do plano, somando arquivos publicados, thumbnails e as reservas de envio direto da última hora.

## Integrações opcionais (todas desligadas por padrão)

| Recurso                        | Como liga                                                                                             | Sem ele                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| E-mail (Brevo)                 | `EMAIL_PROVIDER=brevo` + `BREVO_API_KEY` + `EMAIL_FROM` (obrigatório em produção)                     | `none`/`disabled` só fora de produção                              |
| Login com Google               | `GOOGLE_OAUTH_CLIENT_ID/SECRET/REDIRECT_URI`                                                          | O botão "Continuar com Google" não aparece                         |
| IA (AI Service)                | `AI_PROVIDER` (`anthropic`, `openai` ou os dois) + chave de cada um **e** a feature flag `ai_enabled` | `503`; única rota: `POST /api/v1/ai/summaries` (exemplo, sem tela) |
| Web Push                       | `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` + `VAPID_SUBJECT` (as três)                                  | Só o sino in-app; toggle explica o motivo                          |
| 2FA (TOTP)                     | `TWO_FACTOR_ENCRYPTION_KEY` (32 bytes em base64; `npm run two-factor:key`)                            | Seção do perfil some; ninguém ativa                                |
| Captcha                        | `TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY` (as duas)                                               | Cadastro, login e recuperação de senha só com limite de tentativas |
| Compras e assinaturas (Stripe) | `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET` (as duas)                                               | `/store` responde 404 e as abas somem                              |
| Métricas sem cookies (Umami)   | `ANALYTICS_SCRIPT_URL` + `ANALYTICS_WEBSITE_ID` (as duas)                                             | Nenhum script externo                                              |
| IndexNow                       | `INDEXNOW_KEY` e `npm run indexnow`                                                                   | Os buscadores acham as páginas pelo `sitemap.xml`                  |
| Swagger UI                     | `SWAGGER_ENABLED=true` + `SWAGGER_USER`/`SWAGGER_PASSWORD`                                            | `/api/docs` responde 404                                           |

**Compras únicas** (`/store`, Stripe Checkout, cartão e Pix): o produto pronto é espaço extra; o projeto derivado põe os seus em `src/constants/products.ts`. O preço é sempre o do servidor. Webhook, volta da pessoa e tarefa `billing.sweep` fazem a mesma coisa: perguntar o estado à Stripe e acertar a entrega. Reembolso só pelo admin, total ou parcial, e recolhe em proporção; contestação aberta suspende o que foi entregue. Nunca há bloqueio de conta por contestação. [`docs/operators/billing.md`](docs/operators/billing.md).

**Assinaturas** (mesma tela e mesmas chaves): planos em `src/constants/plans.ts`, por mês ou por ano; os prontos dão espaço. Uma por pessoa. Trocar de plano, cancelar e trocar o cartão ficam no portal da Stripe. Pagamento recusado mantém o plano enquanto a Stripe tenta de novo. Excluir ou banir a conta cancela a renovação; o que já foi pago não é devolvido sozinho.

**Moderação** (flag `moderation_enabled`, desligada): denúncia, remoção, recurso e banimento, por tipo de conteúdo. O único tipo pronto é `account` (remover é banir); o projeto derivado registra os seus. Só admin remove, sempre com motivo; o dono é avisado e recorre uma vez por remoção. Nunca revele ao dono quem denunciou nem que há denúncia em análise. [`docs/operators/moderation.md`](docs/operators/moderation.md).

Feature flags (`ai_enabled`, `moderation_enabled`, `login_restricted`): coleção append-only, valor vigente = registro mais recente, cache de 30 s por instância. `npm run toggle-feature-flag -- <key>`. ADR-011.

## Notificações e PWA

Sino in-app (`/notifications`, badge por polling de 60 s) e Web Push por aparelho. Outros use cases notificam por `CreateNotification` **depois do commit**. O app é instalável (manifest, ícones de placeholder, `sw.js`); o service worker **não guarda HTML nem `/api`**; offline cai em `/offline.html` e 5xx em `/error.html`. Mudança de `version` no `package.json` recarrega os clientes abertos (adiada enquanto há campo em foco). ADR-014 e ADR-015.

## O que exige rede

Tudo que fala com a API. Não há modo offline de dados. Sem rede o app mostra `/offline.html` em novas navegações; assets já guardados continuam servidos.

## O que está em aberto

O boilerplate **não** tem, e não deve ganhar por inferência: canal de suporte, uso offline com dados, tempo real (WebSocket), páginas de produto (landing, sobre). A avaliação antiga de alguns deles está em [`docs/issues/porte-tribal-backlog.md`](docs/issues/porte-tribal-backlog.md); o `ROADMAP.md` é do projeto de origem. O app roda bem em **uma** instância; o que muda com várias: [`docs/known-issues/scalability.md`](docs/known-issues/scalability.md).

## Como manter estes arquivos

Checklist no [`AGENTS.md`](AGENTS.md#arquivos-de-contexto); como escrever, dividir e criar um arquivo novo em [`docs/guidelines/CONTEXT_FILES.md`](docs/guidelines/CONTEXT_FILES.md). O que vai em cada um:

1. Regra de negócio, papel, conta, settings, integração opcional → `CONTEXT.md`.
2. Camada, biblioteca, upload, rota, env, PWA/push/IA → `CONTEXT-ARCHITECTURE.md`.
3. Repository, método público, service, manager, use case, controller ou script → `CONTEXT-CODE.md`.
4. Model ou invariante de persistência → `CONTEXT-ENTITIES.md`.
5. Componente, prop ou regra visual → `CONTEXT-DS.md`.
6. Módulo do domínio com regras próprias → `CONTEXT-<ÁREA>.md`, com linha no índice acima.
