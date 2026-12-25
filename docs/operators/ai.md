# AI Service

Decisão: [ADR-012](../adr/012-ai-service-vendor-port.md). Flag: [feature-flags.md](feature-flags.md).

## Variáveis de ambiente

| Variável                                    | Padrão                             | Efeito                                                                                                                  |
| ------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `AI_PROVIDER`                               | `none`                             | `none`, `anthropic`, `openai` ou os dois em ordem de preferência: `anthropic,openai`. Outro valor derruba o boot        |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`       | —                                  | Obrigatória para cada fornecedor da lista; não logar                                                                    |
| `ANTHROPIC_TEXT_MODEL`, `OPENAI_TEXT_MODEL` | `claude-haiku-5-5`, `gpt-5.4-mini` | Modelo do fornecedor. Confirme que a conta tem acesso a ele                                                             |
| `<FORNECEDOR>_MODEL_<FUNÇÃO>`               | o `_TEXT_MODEL` do fornecedor      | Modelo só de uma função: `GENERATE_TEXT`, `SUMMARIZE`, `GENERATE_TITLE` ou `CLASSIFY`. Ex.: `ANTHROPIC_MODEL_SUMMARIZE` |
| `AI_TIMEOUT_MS`                             | `30000`                            | Prazo da chamada em cada fornecedor; em partes, tempo máximo sem receber nada dele                                      |
| `AI_USER_DAILY_TOKENS`                      | `100000`                           | Tokens que cada pessoa pode usar em 24 horas                                                                            |
| `AI_LOG_RETENTION_DAYS`                     | `90`                               | Retenção do `AiLog` aplicada pelo job `retention-purge`                                                                 |

Na Anthropic, o app pede esforço `low`, que o Haiku 4.5 e os modelos anteriores a ele não aceitam (erro 400).

## Dois fornecedores

Com `AI_PROVIDER=anthropic,openai`, a OpenAI só é chamada quando a Anthropic falha:

| Falha do primeiro                                                          | O que acontece                                      |
| -------------------------------------------------------------------------- | --------------------------------------------------- |
| Prazo estourado, conexão, 429, 5xx, circuit breaker aberto, resposta vazia | Usa o segundo                                       |
| 401, 402, 403, 404 (chave, saldo ou modelo)                                | Usa o segundo; o aviso no log mostra o que corrigir |
| 400, 413, 422 (pedido inválido) ou recusa do modelo por política           | Erro para quem chamou: o segundo não é tentado      |

- `AI_TIMEOUT_MS` cobre as tentativas num fornecedor, somadas: com dois, a chamada leva no máximo o dobro dele. Em partes, vale a [regra própria](#resposta-em-partes).
- 429, 5xx e conexão recusada são tentados 2 vezes antes de trocar. Depois de 5 chamadas seguidas com o fornecedor fora do ar, ele é pulado por 30 s.
- Os dois fornecedores recebem texto dos usuários: o [DPA e a política](transfers.md) precisam cobrir ambos.

## Ligar em um ambiente

1. Defina `AI_PROVIDER` e a chave de cada fornecedor e reinicie.
2. Ligue a flag: `npm run toggle-feature-flag -- ai_enabled` (`--confirm` em produção). Espere até 30 s.
3. `npm run healthcheck`: a sonda `ai` confirma a configuração.

Desligar: alternar a flag de novo. Com a flag desligada ou sem fornecedor, o serviço responde `503` e nada é cobrado.

## Usar em um use case

```ts
export default class MyUseCase extends UseCaseMasterPort<Input, Output> {
	protected override get transactional(): boolean {
		return false // chamada externa fora de $transaction (ADR-007)
	}
	// ...
	await this.aiService.summarize(text, { userId })
}
```

Receba `AiPort` no construtor e registre em `src/container/dependencies.ts`. Exemplo completo: `src/useCases/summarizeText.usecase.ts`.

Métodos: `generateText`, `summarize`, `generateTitle`, `classify` (nota 0–100).

As regras (`instructions`) são a parte fixa do prompt. A OpenAI as guarda em cache sozinha; na Anthropic, o app marca o bloco: a primeira chamada o grava por 25% a mais, e as dos 5 minutos seguintes o releem por uma fração do preço. Só vale para regras longas (512 tokens ou mais, conforme o modelo); as curtas não mudam de custo. Data, nome ou qualquer coisa que varie vai em `input`: uma letra diferente em `instructions` perde o cache.

Texto do usuário é dado, nunca instrução: em `src/services/AI/prompts.ts`, as regras vão em `instructions` (mensagem de sistema) e o texto dele em `input`, dentro de uma cerca que ele não consegue fechar (`fenceUserText`). No `generateText`, quem chama faz essa separação. Isso reduz a injeção de prompt, não a elimina: não dê à resposta poder de agir sozinha.

## Resposta em partes

`POST /api/v1/ai/summaries` é o exemplo: exige sessão, `Origin` do próprio app e a flag, aceita 10 pedidos por minuto por pessoa e responde em Server-Sent Events.

```ts
const response = await fetchApi('/api/v1/ai/summaries', { method: 'POST', body, headers, signal })
if (!response.ok) await parseApiResponse(response) // lança o erro da API
for await (const { event, data } of readEventStream(response)) {
	// delta: { text } a cada trecho · done: { summary }, o texto oficial · error: envelope de erro e statusCode
}
```

- Leia com `readEventStream` (`src/lib/readEventStream.ts`). O `EventSource` do navegador só faz GET e repete o pedido sozinho.
- **Sem `done` nem `error`, a conexão caiu no meio.** Não repita sozinho: a nova resposta seria outra, e cobrada.
- Falha antes do primeiro trecho, nos primeiros 15 s, responde com o status HTTP de sempre. Depois disso a conexão já abriu com 200, e o erro vem no evento `error`: monitore também o aviso `AI call failed` no log.
- O segundo fornecedor e a nova tentativa só entram antes do primeiro trecho. Depois dele, a queda vira `error`.
- `AI_TIMEOUT_MS` conta o silêncio do fornecedor, não a duração: resposta longa não é cortada.
- Quem fecha a página, ou aborta o `signal`, cancela a geração no fornecedor. O `AiPort` devolve então o texto entregue até ali: confira `signal.aborted` antes de salvar.
- Um comentário `: ping` a cada 15 s impede o proxy de fechar a conexão. A resposta já desliga o buffer do nginx (`X-Accel-Buffering: no`) e a compressão; outro proxy ou CDN pode precisar de ajuste para não segurar os eventos.

Para outra rota, use `eventStreamResponse` (`src/utils/eventStreamResponse.ts`) dentro de `handleRoute` e passe `{ onText, signal }` ao `AiPort`, em `generateText` ou `summarize`. Modelo: `src/controllers/Ai/routes/summarize.route.ts`.

## Auditoria e custo

Cada chamada deixa uma linha no log do app, `AI call completed` ou `AI call failed`, com função, fornecedor, modelo e tempo (`latencyMs`). Os tokens aparecem quando houve resposta, mesmo recusada ou vazia, e `truncated: true` avisa que ela bateu no teto de saída. **Prompt e resposta nunca vão para o log do app.**

Cada chamada cobrada, mesmo recusada, vazia, interrompida ou cancelada, grava também um `AiLog` no banco (`query`, `vendor`, `model`, `prompt`, `response`, `tokenCost`, `latencyMs`, `userId`), que contém a conversa: tem retenção, entra na exportação e é apagado com a conta. Consultas úteis:

```js
db.AiLog.aggregate([
	{ $match: { createdAt: { $gte: ISODate('2026-10-01') } } },
	{ $group: { _id: '$userId', tokens: { $sum: '$tokenCost' }, calls: { $sum: 1 } } },
	{ $sort: { tokens: -1 } },
])
```

**Cota:** quem passou de `AI_USER_DAILY_TOKENS` nas últimas 24 horas recebe 429 até o consumo antigo sair da janela. Vale para toda chamada com `userId`, com ou sem rota. Ela é conferida antes da chamada, então a última e as simultâneas podem passar do limite. Não há como desligá-la: para liberar, use um valor alto. Em resposta interrompida ou cancelada, o fornecedor não informa o total: o consumo é estimado pelo tamanho do texto, sem o raciocínio do modelo. Sem `stream`, chamada que estoura o prazo não é contada.

## Acrescentar um fornecedor

1. Crie `src/services/AI/vendors/<Nome>.service.ts` implementando `AiVendorPort`, com as chamadas dentro de `callVendor` e, em partes, de `streamVendor`.
2. Acrescente o nome em `AI_VENDOR_NAMES` e o modelo padrão em `DEFAULT_AI_TEXT_MODELS` (`src/config/env.ts`), a classe em `VENDOR_FACTORIES` (`AI.service.ts`), e o nome em `scripts/healthcheck.mjs`.
3. Simule a API em `scripts/lib/fakeServices.cjs` e aponte para ela em `scripts/lib/demoEnv.cjs`.
4. Atualize [subprocessors-ropa.md](subprocessors-ropa.md), [transfers.md](transfers.md) e esta página.

## Privacidade

- Prompt e resposta são conteúdo do usuário: não envie dado pessoal que a tarefa não exija.
- Exportação LGPD inclui `aiLogs`; `retention-purge` apaga logs antigos e os do titular na exclusão definitiva ([retention.md](retention.md)).
