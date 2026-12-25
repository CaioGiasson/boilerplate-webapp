import OpenAI from 'openai'
import type { AiVendorConfig } from '@/config/env'
import type { AiVendorPort } from '@/services/AI/ai.port'
import type { AiTextRequest, AiTextResult } from '@/services/AI/ai.types'
import { callVendor } from '@/services/AI/vendors/callVendor'
import { openAiCircuitBreaker } from '@/services/resilience/externalBreakers'

export default class OpenAIService implements AiVendorPort {
	readonly name = 'openai'
	private readonly client: OpenAI

	constructor(
		private readonly config: AiVendorConfig,
		client?: OpenAI
	) {
		// Tentativas e prazo ficam em `callVendor`. `logLevel` fixo: em debug, o SDK escreve a conversa no console.
		this.client =
			client ?? new OpenAI({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: 0, logLevel: 'warn' })
	}

	async generateText(request: AiTextRequest): Promise<AiTextResult> {
		const model = this.config.models[request.operation]
		return callVendor({
			vendor: this.name,
			model,
			timeoutMs: this.config.timeoutMs,
			breaker: openAiCircuitBreaker,
			isConnectionError: (error) => error instanceof OpenAI.APIConnectionError,
			call: (signal) =>
				this.client.chat.completions.create(
					{
						model,
						messages: [
							...(request.instructions
								? [{ role: 'system' as const, content: request.instructions }]
								: []),
							{ role: 'user', content: request.input },
						],
					},
					{ signal }
				),
			readAnswer: ({ choices: [choice], usage }) => ({
				text: choice.message.content?.trim() ?? '',
				tokenCost: usage?.total_tokens ?? 0,
				refused: Boolean(choice.message.refusal) || choice.finish_reason === 'content_filter',
				truncated: choice.finish_reason === 'length',
			}),
		})
	}
}
