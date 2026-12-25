# Entidades — Boilerplate Webapp

Modelagem de dados para agentes de IA. **Leia antes de alterar Prisma, relações ou invariantes de persistência.** Regras de produto: [`CONTEXT.md`](CONTEXT.md). Camadas e transações: [`CONTEXT-ARCHITECTURE.md`](CONTEXT-ARCHITECTURE.md).

Snapshot: **2026-12-25**.

Fonte única do shape: `prisma/models/*.prisma`. `npm run prisma-merge` gera `prisma/schema.prisma` — **não editar o gerado**. Banco: MongoDB com replica set (ADR-006). Campo novo se documenta no `///` do model, sem copiar o schema aqui.

## Modelo

```mermaid
erDiagram
  User ||--o{ ActiveSession : userId
  User ||--o{ File : ownerId
  User ||--o{ AiLog : userId
  User ||--o{ AuditEvent : actorId_targetUserId
  User ||--o{ TwoFactorRecoveryCode : userId
  User ||--o{ ModerationCase : ownerId
  User ||--o{ ContentReport : reporterId
  ModerationCase ||--o{ ContentReport : caseId
  User ||--o{ Purchase : userId
  User ||--o| Subscription : userId
  User ||--o{ Notification : userId
  User ||--o{ PushSubscription : userId
```

Sem relações Prisma declaradas: o vínculo é por `ObjectId` guardado (`userId`, `ownerId`). Exclusão em cascata é feita pelo código (`retention-purge`), não pelo banco.

## Coleções

| Model                   | Papel                                                                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `User`                  | Conta. `loginAllowedAt` libera a entrada com o login restrito. Soft delete por `deletedAt` (quarentena de 30 dias); depois anonimizada |
| `ActiveSession`         | Sessões JWT listáveis (`jtiHash` único, `deviceName`, `exp`)                                                                           |
| `SessionEvent`          | Revogações/logouts por `token` (hash do jti) com `exp`; consultado a cada requisição autenticada                                       |
| `File`                  | Registro de objeto no Spaces (`key` único, `status`, `sizeBytes`, `thumbnailKey/Url`); `pending` = envio direto não confirmado         |
| `FeatureFlag`           | Append-only por `key`; vigente = mais recente                                                                                          |
| `TwoFactorRecoveryCode` | Código de recuperação do 2FA (só o hash SHA-256; `usedAt` no uso; `@@unique([userId, codeHash])`)                                      |
| `Job`                   | Fila de jobs (`type`, `payload`, `status`, `attempts`, `runAt`, `lockedUntil`). Sem relação com `User`. Ver abaixo                     |
| `AuditEvent`            | Trilha de auditoria append-only (ação, ator, alvo, IP, `requestId`). Ver abaixo                                                        |
| `AiLog`                 | Auditoria de chamada de IA (fornecedor, modelo, prompt, resposta, tokens, tempo). Conteúdo do usuário                                  |
| `ModerationCase`        | Um por conteúdo (`@@unique([contentType, contentId])`): situação, decisões e recurso. Ver abaixo                                       |
| `ContentReport`         | Denúncia: uma por pessoa e caso                                                                                                        |
| `Purchase`              | Compra única: preço e quantidade do momento, situação, reembolso e contestação. Ver abaixo                                             |
| `Subscription`          | Assinatura da pessoa (`userId` único): cliente na Stripe, plano, situação e fim. Ver abaixo                                            |
| `Notification`          | Sino in-app                                                                                                                            |
| `PushSubscription`      | Aparelho inscrito no Web Push (`endpoint` único)                                                                                       |
| `Example`               | Exemplo de arquitetura (não é domínio)                                                                                                 |

## Invariantes

### `User`

- `email` e `nickname` únicos. Nickname é guardado normalizado; busca usa a forma canônica. Após o hard purge: `email = deleted_<id>@invalid.local`, `nickname = deleted_<id>` (libera os únicos).
- **Soft delete:** `deletedAt` pode ser `null` **ou ausente**. Toda consulta de "usuário ativo" usa `activeWhere`/`NOT_DELETED_WHERE` (`{ deletedAt: null } OR { deletedAt: { isSet: false } }`). Nunca assuma que o campo existe.
- **Campo novo é opcional.** No MongoDB, campo obrigatório ausente em documento antigo quebra a leitura. Padrão: opcional + normalização no código + script de backfill (`role UserRole?` + `normalizeUserRole` + `npm run user-role:backfill`).
- `role`: `USER` | `ADMIN`; ausente conta como `USER`.
- `photoUrl` e `photoThumbnailUrl` guardam a URL **canônica** (não assinada). `photoThumbnailUrl` é ausente em avatares anteriores ao pipeline de imagem; a UI cai para `photoUrl`. Assinatura acontece na saída (`withSignedPublicUser`).
- `sessionsRevokedAt`: sessões emitidas antes são recusadas (compara em milissegundos, pela claim `iatMs` do JWT), e o desafio de 2FA só vale enquanto o campo não mudar.
- `emailTokenHash` guarda o SHA-256 do código; o código cru nunca é gravado. `emailTokenPurpose`: `verify` | `change_old` | `change_new` | `password_reset`.
- `dateOfBirth` e `ageVerifiedAt` não saem em DTO público. `settings` é uma lista `{ key, value }` (só `darkMode` e `language`).
- DTO público: `PublicUser` via `toPublicUser` (allowlist; teste em `tests/repositories/publicUser.dto.test.ts`). Checklist: [`docs/dto-checklist.md`](docs/dto-checklist.md).

### `File`

- `key` único: `{ownerId}/{categoria}/{hash}.webp` (e `{hash}.thumb.webp` em `thumbnailKey`). Legados podem ter outras extensões e não ter thumbnail.
- `sizeBytes` = principal + thumbnail; só `status = published` conta na cota (1 GiB mais `User.extraStorageMb` e o plano: `findStorageQuotaBytes`).
- Ciclo: `pending` → `published` | `failed`; `orphan` quando substituído/removido; o `retention-purge` apaga os objetos de órfãos com mais de 7 dias (as **duas** chaves).

### `Job`

- `status`: `pending` → `running` → `succeeded` | `failed` (ou volta a `pending` com `runAt` de backoff). `attempts` conta as tentativas já iniciadas; `lockedUntil` vencida com `running` = worker morto, o job é retomado. Criado dentro da transação do use case (outbox).
- Tarefa periódica é um único registro, com `_id` derivado do nome (`periodicJobId`): nunca chega a `succeeded`, volta a `pending` com o `runAt` da próxima execução. O `payload` dela guarda só o intervalo.
- **`payload` pode ter dado pessoal** (ex.: e-mail do destinatário): é zerado ao concluir, mantido nos falhos para diagnóstico, e os jobs vencem em 7 d (concluídos) e 30 d (falhos) no `retention-purge`. `lastError` é truncado e nunca inclui o payload. Não entra na exportação LGPD (efêmero, sem histórico do titular).

### 2FA (`User.twoFactor*` e `TwoFactorRecoveryCode`)

- `User.twoFactorEnabledAt` (ativo), `twoFactorSecretEnc` (segredo TOTP cifrado `v1.iv.tag.dados`), `twoFactorPendingSecretEnc` (setup não confirmado) e `twoFactorLastStep` (último passo aceito: impede replay). **Nada disso sai pela API**, nem pela exportação; `UserEntity` só expõe `twoFactorEnabledAt`.
- Consumo de passo e de código de recuperação é atômico (`updateMany` condicional). Desativar apaga segredo e códigos. O hard purge da conta zera os campos e apaga os códigos.

### `AuditEvent`

- Append-only: o repository só tem `record` e consultas; nunca `update`/`delete` por evento. `record` **não lança** (falha de auditoria só vira log). Guarda `action` (`AUDIT_ACTIONS` em `src/constants/audit.ts`), `actorType` (`user|admin|operator|system`), `actorId?`, `targetUserId?`, `metadata?` (curto, não sensível), `ip?` e `requestId?` (do contexto da requisição; ausentes em scripts).
- Nunca guarda senha, token, e-mail nem corpo de requisição. A API de admin não devolve `ip`, `requestId` nem `metadata`.
- Dado pessoal: entra na exportação LGPD (`auditEvents`, sem o id da outra parte), o **IP é zerado** na exclusão definitiva da conta (o evento fica) e os eventos vencem em **365 d** (`AUDIT_LOG_RETENTION_DAYS`, `retention-purge`). [`docs/operators/audit-log.md`](docs/operators/audit-log.md).

### `ModerationCase` e `ContentReport`

- `status`: `open` | `dismissed` | `removed` | `appealed` | `upheld`. Os três últimos são "fora do ar". Só mude por `DECISION_RULES` (`src/constants/moderation.ts`), dentro de `decideModeration`.
- `decisions` só cresce; a última é a que vale. O que esconde o conteúdo é a data gravada **nele** (`User.bannedAt` na conta), não o caso.
- Dado pessoal: exportação sem quem denunciou e sem caso ainda não decidido; caso dispensado vence com a auditoria; o hard purge apaga os casos sobre a pessoa e as denúncias dela.

### `Purchase`

- `status`: `pending` | `awaiting_payment` (Pix ou boleto) | `paid` | `failed` | `expired`. É cópia do que a Stripe diz: só `SyncPurchase` grava, com `version` conferida (`saveState`), e a entrega (`unitsDelivered`) muda na mesma transação.
- `amountCents`, `currency` e `units` são os da hora da compra; mudar `PRODUCTS` não muda compra antiga. `productKey` nunca é renomeada nem apagada (`retired` tira de venda).
- `User.extraStorageMb` só muda por `addExtraStorage` (soma atômica, sem ficar negativo).
- Registro financeiro: entra na exportação (sem os ids da Stripe) e **fica** depois do hard purge, ligado à conta anonimizada.

### `Subscription`

- Cópia do que a Stripe diz: só `SyncSubscription` grava a situação, com `version` conferida. `status` é o da Stripe; o que dá direito ao plano está em `src/constants/plans.ts` (`isActiveSubscription`), e benefício se lê com `findActivePlan`, nunca pela coluna.
- `planKey` nunca é renomeada nem apagada (`retired` tira de venda). `endsAt` preenchido = não renova.
- Conta apagada ou banida: `requestCheck` na mesma transação, e a próxima `billing.sweep` para a cobrança. Outro caminho que tire a conta do ar precisa chamá-la.
- A linha fica depois do hard purge, como `Purchase`.

### `AiLog`, `Notification`, `PushSubscription`

- Dado pessoal: entram na exportação LGPD (exceto `endpoint`, `p256dh` e `auth` da assinatura) e são apagados no hard purge da conta. Retenção: `AiLog` 90 d, `Notification` 180 d.
- `PushSubscription.endpoint` é único: reinscrever o mesmo aparelho por outra conta **transfere** a assinatura. Máximo de 10 por usuário. `p256dh`/`auth` são segredo: nunca em log nem export.
- `Notification.link` é caminho interno (`isSafeInAppLink`).

### `FeatureFlag`

Nunca atualizar nem apagar: toda mudança é um registro novo. Chave ausente = desligada.

## Índices e performance

Índices declarados nos próprios models (`@@index`/`@@unique`); TTL e parcial, que o Prisma não declara, em `scripts/lib/extraIndexes.cjs`; veja [`docs/operators/prisma-indexes.md`](docs/operators/prisma-indexes.md) e [`docs/operators/database-pool.md`](docs/operators/database-pool.md) para o pool por instância.

## Como manter este arquivo

Model, campo com regra própria ou invariante nova → atualize a seção do model e a data do snapshot. Mudança de schema também pede: DTO (`User.dto.ts` quando público), exportação (`exportUserData`), purge (`retention-purge.mjs`) e, em `User`, o padrão opcional + backfill acima.
