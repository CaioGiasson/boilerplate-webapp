import Anthropic from '@anthropic-ai/sdk'
import type { AiVendorConfig } from '@/config/env'
import { AiVendorError } from '@/services/AI/AiVendorError'
import type { AiVendorPort } from '@/services/AI/ai.port'
import type { AiTextRequest, AiTextResult } from '@/services/AI/ai.types'
import { callVendor } from '@/services/AI/vendors/callVendor'
import { anthropicCircuitBreaker } from '@/services/resilience/externalBreakers'

/** Teto obrigatório na API. O raciocínio do modelo também conta nele, por isso a folga. */
const MAX_OUTPUT_TOKENS = 16_000

function sumTokens(usage: Anthropic.Usage): number {
	return (
		usage.input_tokens +
		usage.output_tokens +
		(usage.cache_creation_input_tokens ?? 0) +
		(usage.cache_read_input_tokens ?? 0)
	)
}

export default class AnthropicService implements AiVendorPort {
	readonly name = 'anthropic'
	private readonly client: Anthropic

	constructor(
		private readonly config: AiVendorConfig,
		client?: Anthropic
	) {
		// `maxRetries: 0`: as tentativas são controladas em `callVendor`, junto do circuit breaker.
		this.client = client ?? new Anthropic({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: 0 })
	}

	async generateText(request: AiTextRequest): Promise<AiTextResult> {
		const model = this.config.models[request.operation]
		const response = await callVendor({
			vendor: this.name,
			breaker: anthropicCircuitBreaker,
			isConnectionError: (error) => error instanceof Anthropic.APIConnectionError,
			call: () =>
				this.client.messages.create({
					model,
					max_tokens: MAX_OUTPUT_TOKENS,
					// Resumo, título e nota são tarefas curtas: pouco raciocínio responde antes e custa menos.
					output_config: { effort: 'low' },
					...(request.instructions ? { system: request.instructions } : {}),
					messages: [{ role: 'user', content: request.input }],
				}),
		})

		if (response.stop_reason === 'refusal') {
			throw new AiVendorError(this.name, 'refused')
		}
		const text = response.content
			.map((block) => (block.type === 'text' ? block.text : ''))
			.join('')
			.trim()
		if (!text) {
			throw new AiVendorError(this.name, 'empty')
		}

		return { text, vendor: this.name, model, tokenCost: sumTokens(response.usage) }
	}
}
