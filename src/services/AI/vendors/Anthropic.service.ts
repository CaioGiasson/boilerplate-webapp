import Anthropic from '@anthropic-ai/sdk'
import type { AiVendorConfig } from '@/config/env'
import type { AiVendorPort } from '@/services/AI/ai.port'
import type { AiStream, AiTextRequest, AiTextResult } from '@/services/AI/ai.types'
import { callVendor, streamVendor, type VendorStreamState } from '@/services/AI/vendors/callVendor'
import { anthropicCircuitBreaker } from '@/services/resilience/externalBreakers'

/** Teto obrigatório na API. O raciocínio do modelo também conta nele, por isso a folga. */
const MAX_OUTPUT_TOKENS = 16_000

type InputUsage = Pick<Anthropic.Usage, 'input_tokens' | 'cache_creation_input_tokens' | 'cache_read_input_tokens'>

function sumInputTokens(usage: InputUsage): number {
	return usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0)
}

function readEvent(event: Anthropic.RawMessageStreamEvent, state: VendorStreamState): string | undefined {
	switch (event.type) {
		case 'message_start':
			state.inputTokens = sumInputTokens(event.message.usage)
			return undefined
		case 'content_block_delta':
			return event.delta.type === 'text_delta' ? event.delta.text : undefined
		case 'message_delta':
			state.outputTokens = event.usage.output_tokens
			state.refused = event.delta.stop_reason === 'refusal'
			state.truncated = event.delta.stop_reason === 'max_tokens'
			return undefined
		case 'message_stop':
			state.finished = true
			return undefined
		default:
			return undefined
	}
}

export default class AnthropicService implements AiVendorPort {
	readonly name = 'anthropic'
	private readonly client: Anthropic

	constructor(
		private readonly config: AiVendorConfig,
		client?: Anthropic
	) {
		// Tentativas e prazo ficam em `callVendor`. `logLevel` fixo: o SDK escreve trechos da conversa no console, em
		// debug e também quando um evento chega corrompido.
		this.client =
			client ??
			new Anthropic({
				apiKey: config.apiKey,
				timeout: config.timeoutMs,
				streamIdleTimeout: config.timeoutMs,
				maxRetries: 0,
				logLevel: 'off',
			})
	}

	async generateText(request: AiTextRequest): Promise<AiTextResult> {
		return callVendor({
			...this.vendorOptions(request),
			call: (signal) => this.client.messages.create(this.buildParams(request), { signal }),
			readAnswer: ({ content, stop_reason, usage }) => ({
				text: content.map((block) => (block.type === 'text' ? block.text : '')).join(''),
				tokenCost: sumInputTokens(usage) + usage.output_tokens,
				refused: stop_reason === 'refusal',
				truncated: stop_reason === 'max_tokens',
			}),
		})
	}

	async streamText(request: AiTextRequest, stream: AiStream): Promise<AiTextResult> {
		return streamVendor(
			{
				...this.vendorOptions(request),
				sdkLimitsIdle: true,
				// O silêncio já gastou o prazo inteiro: repetir dobraria a espera.
				isTransientError: (error) =>
					error instanceof Anthropic.APIError && !(error instanceof Anthropic.APIConnectionTimeoutError),
				inputChars: (request.instructions?.length ?? 0) + request.input.length,
				open: (signal) =>
					this.client.messages.create({ ...this.buildParams(request), stream: true }, { signal }),
				readEvent,
			},
			stream
		)
	}

	private vendorOptions(request: AiTextRequest) {
		return {
			vendor: this.name,
			model: this.config.models[request.operation],
			timeoutMs: this.config.timeoutMs,
			breaker: anthropicCircuitBreaker,
			isTransientError: (error: unknown) => error instanceof Anthropic.APIError,
		} as const
	}

	private buildParams({ operation, instructions, input }: AiTextRequest): Anthropic.MessageCreateParamsNonStreaming {
		return {
			model: this.config.models[operation],
			max_tokens: MAX_OUTPUT_TOKENS,
			// Resumo, título e nota são tarefas curtas: pouco raciocínio responde antes e custa menos.
			output_config: { effort: 'low' },
			// As regras são a parte fixa do prompt: em cache, a próxima chamada relê por uma fração do preço. Abaixo do
			// tamanho mínimo do modelo, a API ignora a marca.
			...(instructions
				? { system: [{ type: 'text', text: instructions, cache_control: { type: 'ephemeral' } }] }
				: {}),
			messages: [{ role: 'user', content: input }],
		}
	}
}
