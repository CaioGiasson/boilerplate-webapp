# ADR-003 — Master port com transação Prisma

- **Status:** Aceito (leituras fora de TX — DATA-05 resolvido; storage fora de TX — ver ADR-007)
- **Data:** 2026-08-23 (revisado em 2026-12-25)

## Contexto

Use cases frequentemente fazem múltiplos writes (User + File + Image). Precisamos de unidade de trabalho consistente e padrão uniforme herdado do boilerplate-backend.

## Decisão

- Todo use case estende `UseCaseMasterPort<Input, Output>`.
- `run()` executa `validate()` e depois `execute()` dentro de `runInTransaction()` (ou `runWithoutTransaction` se `transactional = false`).
- Repositories recebem `Prisma.TransactionClient` via `injectables.prisma`.
- Conflito de escrita (P2034): `runInTransaction` repete a transação, com espera aleatória curta, e responde 409 `CONCURRENT_WRITE` depois de 5 tentativas. Efeitos externos saem por `injectables.afterCommit`, uma vez só, depois do commit (2026-12-25).
- Proibido usar root client dentro de `execute` para writes de domínio na mesma UoW — **exceção:** fases storage documentadas em ADR-007 (`workUnitPhases.ts`).

## Consequências

### Positivas

- Padrão único; mutações multi-write atômicas.
- Logging centralizado por use case.

### Negativas

- O padrão é abrir TX, inclusive em GETs que não o desligam — overhead em leituras (DATA-05). _Resolvido:_ leituras puras usam `transactional = false`, e `tests/conventions/useCaseTransactions.test.ts` acusa leitura que abre TX e use case sem TX com mais de uma escrita.
- Depois do commit, uma falha de e-mail não desfaz os dados. Onde o fluxo depende do e-mail, o use case trata a falha (ex.: `sendEmailChallenge` devolve a validade do código anterior quando o novo não chega a sair).
- Curva de aprendizado para novos contribuidores.

## Referências

- `src/masterPorts/UseCase.masterport.ts`
- `src/managers/Db.manager.ts`
- PERFORMANCE-REPORT (DATA-05)
- `tasks/lessons.md` (TX / root client)
