# Código — Boilerplate Webapp

Inventário para agentes de IA: pastas, repositories e métodos, services, managers, controllers, use cases e scripts. **Leia antes de criar ou alterar** repository, service ou use case, para reaproveitar o que existe. Camadas e regras: [`CONTEXT-ARCHITECTURE.md`](CONTEXT-ARCHITECTURE.md).

Snapshot: **2026-12-27**. Os nomes são os do código: `tests/conventions/contextFiles.test.ts` acusa repository, método, service e use case que falta ou que não existe mais. Observação vai entre parênteses ([formato](docs/guidelines/CONTEXT_FILES.md#limites)).

## Pastas

```
src/
  app/                 App Router: [locale]/ (páginas), api/ (rotas finas), manifest.ts, global-error.tsx
  components/          admin/ auth/ ds-catalog/ errors/ files/ (`FileUploader`) home/ layout/ legal/ notifications/ pwa/ settings/ ui/ (Radix)
  config/              env.ts (getters e validação), securityHeaders.ts
  constants/           app.ts (APP_NAME, APP_VERSION), texts/{pt,en,es,types}.ts, storageQuota.ts, userRole.ts, ...
  container/           dependencies.ts (composition root)
  controllers/         Admin Auth Example Notification Push User  (X.controller.ts + routes/*.route.ts)
  design-system/       componentes reutilizáveis (ver CONTEXT-DS.md)
  errors/              AppError e subclasses
  hooks/               useMediaQuery, useHydrated, useRequest, useUnreadNotificationCount, useUploadQueue
  i18n/                routing, navigation, request
  lib/                 clientes de API do browser (auth-client, push-client, notifications-client, files-client), uploadQueue, readEventStream (SSE), turnstile (script do captcha), pwa/, image/, errors/
  managers/            Cookies Db Error FeatureFlag Log Settings
  masterPorts/         UseCase.masterport.ts
  middleware/          auth.middleware.ts, rateLimit.middleware.ts, captcha.middleware.ts (`assertCaptcha`), uploadLimit.middleware.ts (`withUploadSlot`)
  proxy.ts             idioma na URL (next-intl); convenção do Next 16, antigo middleware.ts
  repositories/        acesso ao Prisma
  schemas/             Zod compartilhado (uploadPhoto, userSetting)
  services/            AI Captcha Email Example GoogleOAuth resilience Storage WebPush
  useCases/            regras de domínio
  utils/               funções puras e helpers
prisma/models/*.prisma (fonte) → prisma/schema.prisma (gerado por prisma/merge.mjs; não editar)
public/                sw.js, offline.html, error.html, error-guard.js, theme.js, ícones PWA
scripts/               operador e jobs (ver abaixo)
tests/                 espelha src/
docs/                  architecture, adr/, operators/, issues/, openapi.yaml
requests/              .http por área + README (inventário de rotas)
```

## Repositories

Todos recebem `Prisma.TransactionClient` e lançam `RepositoryError` em falha de banco. Ao lado do de `User`: `User.dto.ts` (`mapUser`, `toPublicUser`) e `User.helpers.ts` (`activeWhere`).

- **`User`**: `create`, `findByEmail`, `findByPendingEmail`, `findByNickname`, `findNicknamesByIds`, `findById`, `listActiveKeyset`, `findByIdIncludingDeleted`, `findByEmailIncludingDeleted`, `findByNicknameIncludingDeleted`, `updateProfile`, `updatePassword`, `updatePasswordClearingEmailChallenge`, `updateLastLoginDevice`, `setEmailChallenge`, `restoreEmailChallenge`, `clearEmailChallenge`, `clearEmailChangeChallenge`, `markEmailVerified`, `clearEmailVerified`, `applyPendingEmail`, `findByEmailTokenHash`, `setBannedAt`, `rememberGoogleSub`, `linkGoogle`, `unlinkGoogle`, `softDeleteQuarantine`, `clearDeletedAt`, `anonymizeAndSoftDelete`, `listIdsWithDeletedAt`, `listIdsDeletedBefore`, `findExtraStorageMb`, `addExtraStorage`, `listAdmins`
- **`File`**: `findByKey`, `createPending` (aceita `thumbnailKey/Url`), `markPublished`, `finishPending`, `markFailed`, `markOrphanByUrl`, `findById`, `listPublishedByOwner`, `listOwnedForErasure`, `markOrphanById`, `countPublishedByOwner`, `sumPublishedBytesByOwner`, `sumReservedBytesByOwner`
- **`ActiveSession`**: `create`, `upsertFromClaims`, `listByUserId`, `findByIdForUser`, `deleteById`, `deleteAllForUserExceptJti`, `deleteAllForUser`, `deleteByJti`, `existsForJti`
- **`SessionEvent`**: `create`, `createFromJtiHash`, `existsForJti`
- **`FeatureFlag`**: `findLatestValue`, `append`
- **`Job`**: `enqueue`, `claimNext` (atômico), `renewLock`, `markSucceeded`, `scheduleRetry`, `postpone`, `markFailed`, `ensurePeriodic`, `scheduleNextRun`, `countByStatus`
- **`TwoFactor`**: `findState`, `savePendingSecret`, `activate`, `disable`, `consumeStep`, `replaceRecoveryCodes`, `consumeRecoveryCode`, `countRecoveryCodesRemaining` (segredos sempre cifrados)
- **`AuditEvent`**: `record` (nunca lança), `listPage`, `listByUser`
- **`ModerationCase`**: `findById`, `findByContent`, `listPage`, `listByOwner`, `create`, `countReport`, `addDecision`, `addAppeal`
- **`ContentReport`**: `existsForReporter`, `create`, `listByCase`, `listByReporter`
- **`Purchase`**: `create`, `findById`, `findIdByPaymentIntent`, `findLatestOpen`, `listPage`, `listByUser`, `listIdsToCheck`, `saveState` (só com a versão lida), `markChecked`
- **`Subscription`**: `findByUser`, `findUserIdByCustomer`, `findActivePlan` (os benefícios de agora), `saveCheckout`, `saveState` (só com a versão lida), `listUserIdsToCheck`, `requestCheck`, `markChecked` (falhou: volta em 1 h)
- **`AiLog`**: `create`, `countByUserSince`, `sumTokensByUserSince`, `listByUser`
- **`Notification`**: `create`, `listByUser`, `countUnread`, `markRead`, `markAllRead`, `listAllByUser`
- **`PushSubscription`**: `upsertByEndpoint`, `listByUser`, `countByUser`, `deleteByEndpoint`, `deleteExpiredByEndpoint`
- **`Example`**: `create`, `recoverFromCache` (exemplo da arquitetura)

## Services (atrás de portas)

- **`Storage/Storage.service`**: S3/Spaces: `upload`, `deleteObject`, `getPresignedGetUrl`, `getPresignedPutUrl`, `readObjectStart`, `copyIfUnchanged`, `buildPublicUrl`, `keyFromCanonicalUrl` (`storage.port.ts`)
- **`Storage/File.manager`**: `storeAvatar`, `storeImage` (normaliza + thumbnail), `requestDirectUpload`, `completeDirectUpload`, `discardDirectUpload`, `orphanByUrl`, `deletePublishedByFileId`, `deleteAllOwnedObjectsByOwner`, `thumbnailKeyFor`
- **`Storage/imageProcessor`**: `SharpImageProcessor` (`ImageProcessorPort`), `normalizeToWebp`, `resizeThumbnailWebp`, `isWebpBuffer`
- **`Storage/storageQuota`**: `findStorageQuotaBytes` (cota grátis + espaço comprado + plano)
- **`Storage/StorageUrl.service`**: URL assinada com cache; `withSignedPublicUser` (foto e thumbnail)
- **`Storage/RemoteFetch.service`**: `fetchImage` seguro contra SSRF
- **`Email/Email.service`**: Fachada `getEmailService()` → `Brevo.service` ou noop (`email.port.ts`)
- **`GoogleOAuth/GoogleOAuth.service`**: Authorization Code (`googleOAuth.port.ts`)
- **`AI/AI.service`**: `AIService` (`AiPort`): `generateText`, `summarize`, `generateTitle`, `classify`, os dois primeiros também em partes (`AiStream`); `getAIService()`; `AiLog.recorder`; `AiQuota`; `generateWithFallback`; `vendors/Anthropic.service`, `vendors/OpenAI.service`
- **`Captcha/Turnstile.service`**: `isEnabled`, `verify` (`captcha.port.ts`); na tela, o hook `useCaptcha` (`src/components/auth`)
- **`Billing/Stripe.service`**: `isEnabled`, `createCheckout`, `readPayment`, `refund`, `parseWebhook`, `findPurchaseId` (`billing.port.ts`); `Billing/disputes` (o que cada situação de contestação significa)
- **`Billing/StripeSubscriptions.service`**: `isEnabled`, `createCustomer`, `read`, `stopRenewals`, `openCheckout`, `openPortal` (`subscriptions.port.ts`); as duas usam `Billing/stripeClient`
- **`WebPush/WebPush.service`**: `sendToUser`, `isEnabled`, `getPublicKey`, `buildPushBody` (`webPush.port.ts`)
- **`resilience/externalBreakers`**: Circuit breakers: brevo, spaces, anthropic, openai, turnstile, stripe
- **`Example/Example.service`**: Exemplo de serviço

## Managers

`Cookies.manager` (cookies no browser), `Db.manager` (`getPrismaClient`, `runInTransaction`, `runWithoutTransaction`), `Error.manager`, `FeatureFlag.manager` (`isFeatureActive`, `FEATURE_FLAGS`, cache 30 s), `Log.manager` (`info`, `warn`, `error`; redige segredos), `Settings.manager` (`SETTINGS_KEYS`, `list`, `set`).

## Use cases

- **Cadastro e login**: `registerUser`, `getRegistrationStatus`, `loginUser`, `logoutUser`, `checkNicknameAvailability`, `getUserProfile`
- **Google**: `startGoogleOAuth`, `handleGoogleOAuthCallback`, `completeGoogleRegistration`, `linkGoogleAccount`, `unlinkGoogleAccount`
- **E-mail e senha**: `sendEmailVerification`, `confirmEmailChallenge`, `requestEmailChange`, `forgotPassword`, `resetPassword`, `changeUserPassword`
- **Perfil**: `updateUserProfile`, `uploadUserPhoto`, `setUserSetting`, `getUserStorageStats`, `exportUserData`
- **Arquivos**: `requestFileUpload`, `completeFileUpload`, `discardFileUpload` (envio direto ao Spaces)
- **Sessões**: `listUserSessions`, `revokeUserSession`, `revokeOtherUserSessions`
- **Exclusão**: `deleteUserAccount`, `getAccountDeletionStatus`, `cancelAccountDeletion`, `keepAccountDeletion`
- **2FA**: `getTwoFactorStatus`, `beginTwoFactorSetup`, `enableTwoFactor`, `disableTwoFactor`, `regenerateRecoveryCodes`, `verifyTwoFactorLogin` (+ `shared/completeLogin`, `shared/secondFactor`, `shared/loginRestriction`)
- **Moderação**: `reportContent`, `listModerationCases`, `getModerationCase`, `decideModeration`, `getModerationAppeal`, `appealModeration` (+ `shared/moderatedContent`: registro dos tipos de conteúdo; `shared/notifyModerationDecision`)
- **Compras**: `startCheckout`, `syncPurchase` (única que grava o estado e entrega), `refreshPurchase`, `processBillingWebhook`, `sweepBilling`, `refundPurchase`, `listPurchases`, `listAdminPurchases` (+ `shared/productDelivery`: entrega por tipo de produto; `shared/notifyPurchaseChange`; `shared/billingNotices`; `shared/purchaseView`)
- **Assinaturas**: `startSubscription`, `syncSubscription` (única que grava o estado), `getSubscription`, `openBillingPortal` (+ `shared/subscriptionView`). Webhook e `sweepBilling` são os mesmos das compras
- **Admin**: `listAdminUsers`, `listAuditEvents`, `createImpersonationToken`, `consumeImpersonationToken`
- **Notificações**: `createNotification` (ponto de entrada interno), `listNotifications`, `markNotificationRead`, `markAllNotificationsRead`
- **Push**: `registerPushSubscription`, `unregisterPushSubscription`, `sendTestPushNotification`
- **IA**: `summarizeText` (exemplo, em partes ou inteiro)
- **Exemplo**: `recoverOrGenerateExample`

## Utils relevantes

`session.ts` (JWT, cookies, impersonamento), `password.ts` / `passwordPolicy.ts`, `nickname.ts`, `emailCode.ts` / `emailToken.ts`, `emailMessages.ts` (um construtor por e-mail) / `emailTemplate.ts` (modelo HTML e texto, que escapa os valores), `csrfOrigin.ts`, `publicOrigin.ts`, `clientIp.ts`, `safeImageUrl.ts` (`parsePublicHttpUrl`, `isBlockedIp`, `isBlockedHostname`), `safeReturnUrl.ts`, `safeInAppLink.ts`, `adminAccess.ts` (`assertAdmin`), `objectId.ts` (`isObjectId`), `appealToken.ts`, `jsonValueToBoolean.ts`, `parseProbabilityScore.ts`, `maskEmail.ts`, `money.ts` (`formatMoney`, `minorUnitDigits`), `retryWithJitter.ts`, `circuitBreaker.ts`, `idempotency.ts`, `workUnitPhases.ts`, `routeHandler.ts` (`handleRoute`), `Api.presenter.ts`, `healthAccess.ts`, `swaggerAccess.ts`.

## Scripts (`npm run …`)

Índice completo e flags: [`scripts/README.md`](scripts/README.md).

- **Verificação**: `healthcheck`, `test-environment`, `test-email`, `check:lockfile-native`, `smoke:multi-instance`, `smoke:image`, `smoke:vm`, `analyze`
- **Operador**: `e2e:prepare`, `jobs:status`, `change-user-password`, `change-user-role`, `promote-admin`, `user-allow`, `user-revoke`, `restrict-login`, `two-factor:reset`, `toggle-feature-flag`, `indexnow`, `unconfirm-account`, `list-users`
- **Dados**: `db:backup`, `db:restore`, `db:ensure-indexes`, `db:migrate`, `user-role:backfill`, `nickname:backfill`, `email:backfill-verified`, `files:backfill-thumbnails`
- **Spaces**: `spaces:cors`, `spaces:make-private`, `spaces:migrate-keys`, `spaces:purge-orphans`
- **Cron**: `cron -- retention-purge`, `cron:retention`
- **Geração**: `vapid:keys`, `two-factor:key`, `pwa:icons`, `mongo:keyfile`, `mongo:migrate-to-auth`
- **Projeto novo**: `demo` e `demo:screenshots` (app em memória com dados de exemplo e prints; [`docs/operators/demo.md`](docs/operators/demo.md)), `init-project` (renomeia nome/slug/textos legais e gera `.env` com segredos, nomes do Compose e portas próprias), `seed:dev` (admin + usuário de dev), `gen:module` (CRUD de entidade em todas as camadas; [`docs/operators/gen-module.md`](docs/operators/gen-module.md))
