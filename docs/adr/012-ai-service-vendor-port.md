# ADR-012 — AI Service com porta de fornecedor

- **Status:** Aceito, com as atualizações [dois fornecedores](#atualização-dois-fornecedores) e [resposta em partes](#atualização-resposta-em-partes)
- **Data:** 2026-10-26

## Contexto

O `tribalRPGBot` integra a OpenAI por um `AIService` que monta prompts, chama um fornecedor e grava toda chamada em `aiLog`. O boilerplate precisa da mesma capacidade, mas opcional: o app sobe sem chave, o fornecedor é trocável e o gasto é auditável.

## Decisão

- **Porta e vendor.** Use cases dependem de `AiPort` (`src/services/AI/ai.port.ts`); o SDK só existe em `src/services/AI/vendors/`. Trocar de fornecedor = classe nova que implementa `AiVendorPort` + ajuste em `getAIService()`.
- **Opcional por padrão.** `AI_PROVIDER=none` (default) não exige chave. Com `openai`, `OPENAI_API_KEY` é obrigatória e validada no boot. O modelo de texto é `OPENAI_TEXT_MODEL` (default `gpt-5.4-mini`).
- **Duas travas antes de chamar o fornecedor:** fornecedor configurado **e** feature flag `ai_enabled` ligada (ADR-011); caso contrário `503 ServiceUnavailableError`.
- **Auditoria fora da transação.** Toda chamada cobrada grava `AiLog` por `AiLogRecorder`, que usa `runWithoutTransaction`. Use cases que chamam IA são `transactional = false`: chamada externa nunca fica dentro de `$transaction` (ADR-007) e o registro de uma chamada paga não é revertido junto com o use case. Falha ao gravar o log **não** derruba a resposta já obtida; vai para o log da aplicação.
- **Sem rota HTTP.** O boilerplate não expõe endpoint de IA. `SummarizeText` é um use case de exemplo com testes, sem controller. Rota futura exige `requireAuth`, rate limit, cota por usuário (`AiLogRepository.sumTokensByUserSince`) e a flag.
- **Resiliência.** Circuit breaker `openai` + `retryWithJitter` com até 2 tentativas para 429/5xx/falha de conexão. O SDK roda com `maxRetries: 0` para não somar retentativas. (O tribal não retenta.)
- **Limite de entrada.** `AI_MAX_INPUT_CHARS` (20 000) por chamada; texto do usuário vai delimitado no prompt (`<texto>…</texto>`) com instrução de ignorar comandos dentro dele, o que reduz — não elimina — injeção de prompt.
- **Fora do escopo:** geração de imagem, comandos inferidos e prompts de domínio do tribal.

## Consequências

### Positivas

- Boilerplate sem dependência obrigatória de IA; testes usam um vendor falso, sem rede.
- Custo e conteúdo das chamadas auditáveis, com retenção, exportação e exclusão (LGPD).

### Negativas / trade-offs

- `AiLog` guarda prompt e resposta (conteúdo do usuário): entra na exportação, na retenção de 90 dias (`AI_LOG_RETENTION_DAYS`) e na exclusão definitiva.
- OpenAI passa a ser suboperador com transferência internacional quando habilitada (ver `docs/operators/subprocessors-ropa.md` e `transfers.md`).
- Propagação da flag `ai_enabled` leva até 30 s por instância.
- `zod` foi atualizado de 3.24.2 para 3.25.76 por causa do peer opcional do SDK `openai` 6.x.

## Atualização: dois fornecedores

- `AI_PROVIDER` aceita uma lista em ordem de preferência. `generateWithFallback` passa ao seguinte quando o anterior está fora do ar, sem cota, com chave inválida ou devolve vazio. Pedido inválido e recusa por política não passam adiante: teriam o mesmo destino, e o segundo fornecedor não serve para contornar a política do primeiro.
- As regras do prompt vão como mensagem de sistema, separadas do texto do usuário.
- `AiVendorError` não guarda o erro original, porque a mensagem do fornecedor pode repetir o prompt e a causa de um erro vai para o log.
- `AiLog` ganhou `vendor` e `latencyMs`, nulos nos registros antigos. Não há migração.
- Cada fornecedor tem um prazo só, que cobre as tentativas e a leitura da resposta. Pedido inválido não conta para o circuit breaker: a entrada ruim de uma pessoa não desvia as outras.

## Atualização: resposta em partes

- `AiPort` aceita `stream` (`onText` e `signal`). Troca de fornecedor e nova tentativa só acontecem antes do primeiro trecho: depois dele, repetiriam o que a pessoa já leu.
- Cancelar não é erro: a chamada devolve o que foi entregue, o fornecedor para de gerar e o `AiLog` registra o consumo estimado. Também não conta para o circuit breaker, nem a favor.
- O boilerplate passa a ter uma rota de IA, `POST /api/v1/ai/summaries`, com sessão, limite de pedidos, cota diária de tokens (`AI_USER_DAILY_TOKENS`) e a flag. A cota fica no `AIService` e vale para toda chamada com `userId`.
- SSE, e não WebSocket: funciona com `next start` e atravessa proxies HTTP. A falha antes do primeiro evento, nos primeiros 15 s, mantém o status HTTP; depois, vira o evento `error`.

## Referências

- `src/services/AI/`, `src/repositories/AiLog.repository.ts`, `src/useCases/summarizeText.usecase.ts`
- `docs/operators/ai.md`
