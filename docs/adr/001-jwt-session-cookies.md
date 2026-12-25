# ADR-001 — Sessão JWT em cookie HTTP-only

- **Status:** Aceito
- **Data:** 2026-08-23

## Contexto

A API precisa autenticar requests stateless (Next.js serverless-friendly) sem expor tokens em localStorage (XSS). Sessões devem ser revogáveis server-side (`ActiveSession`).

## Decisão

- Emitir JWT (via `jose`) com claims mínimas: `userId`, `device`, `jti`, `iatMs`.
- Armazenar em cookie **HTTP-only**, `SameSite=Lax`, `Secure` em produção.
- Nome do cookie: `app-session` (dev) / `__Host-app-session` (prod, exige HTTPS).
- Cookie auxiliar `app-device` (UUID) para alerta de novo login.
- Horário de emissão também em milissegundos (`iatMs`), comparado com `User.sessionsRevokedAt` em `wasIssuedBeforeRevocation`: o `iat` do JWT só tem segundos, e o login logo depois da revogação nasceria revogado. Token sem `iatMs` usa `iat`.
- TTL configurável via env; hash de `jti` persistido para revogação.

## Consequências

### Positivas

- Mitiga XSS roubando token via JS.
- Compatível com App Router e rotas API.

### Negativas

- Exige TLS correto em produção (`__Host-` prefix).
- CSRF mitigado com `assertSameOrigin` em toda rota que grava.

## Referências

- `src/utils/session.ts`
- `src/useCases/loginUser.usecase.ts`
- SECURITY-REPORT (SEC-I13, SEC-I15)
