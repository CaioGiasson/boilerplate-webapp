# Erros e Validação — App

## 1. Hierarquia de erros

Implementação em [`src/errors/`](../../src/errors/):

```
AppError (abstract)
  ├── ClientError          → HTTP 4xx
  │     ├── ValidationError
  │     ├── NotFoundError
  │     ├── UnauthorizedError
  │     ├── ForbiddenError
  │     ├── ConflictError
  │     └── TooManyRequestsError (+ Retry-After)
  ├── DomainError          → regras de negócio
  │     └── UseCaseError
  └── InfraError           → HTTP 5xx / infra
        ├── RepositoryError
        ├── ServiceError
        └── IntegrationError
```

- Preferir subclasses tipadas a `throw new Error` genérico.
- Use cases/controllers lançam erros da hierarquia; [`handleRoute`](../../src/utils/routeHandler.ts) converte `AppError` → JSON via `ApiPresenter.error`.
- **`catch (error: unknown)`** — nunca `any`.

---

## 2. Resposta HTTP de erro

```json
{ "success": false, "message": "…", "code": "VALIDATION_ERROR" }
```

Erros não mapeados → 500 com mensagem genérica (`ApiPresenter.unknownError()`), sem vazar stack ao cliente.

### Código próprio e `data`

Quando a tela precisa reagir de um jeito a cada erro do mesmo status (403, 404, 409 ou 429), dê a ele um código próprio, em maiúsculas com `_`. Se ela também precisa de um valor, mande em `data`:

```ts
throw new ConflictError('Plan limit reached', 'PLAN_LIMIT_REACHED', { limit: 3 })
throw new TooManyRequestsError('Daily limit reached', 3600, 'DAILY_LIMIT_REACHED', { limit: 10 })
```

```json
{ "success": false, "message": "Plan limit reached", "code": "PLAN_LIMIT_REACHED", "data": { "limit": 3 } }
```

Na tela, veja o código **antes** da mensagem padrão, que sai do status (todo 403 vira "sem permissão"):

```ts
if (error instanceof ApiClientError && error.code === 'PLAN_LIMIT_REACHED') {
	// error.data é `unknown`: confira o formato antes de usar
}
```

- `data` chega a quem chamou a API: nada de id interno, dado de outra pessoa ou detalhe da falha. Só aceita valores simples (texto, número, booleano, nulo) e listas deles.
- Sem código próprio, valem os padrões (`FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`). Trocar o código de um erro que já existe quebra quem depende dele.
- Código novo entra na descrição da resposta da rota em `docs/openapi.yaml`.

---

## 3. Validação

| Camada            | Responsabilidade                                                             |
| ----------------- | ---------------------------------------------------------------------------- |
| Rota / controller | Zod (body, query, params); limites em `src/schemas/`, `src/utils/*Limits.ts` |
| Use case          | Regras de domínio (ownership, estado, quotas)                                |

Nenhum dado não validado deve executar lógica de negócio.

---

## 4. Integrações externas

Toda chamada a Brevo/Spaces/import remoto:

- timeout configurável;
- try/catch ou erro tipado (`ServiceError` / `IntegrationError`);
- retry com jitter onde aplicável (429/5xx);
- circuit breaker em dependências críticas.
