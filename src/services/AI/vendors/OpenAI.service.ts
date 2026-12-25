import OpenAI from 'openai'
import type { AiVendorConfig } from '@/config/env'
import { AiVendorError } from '@/services/AI/AiVendorError'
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
		// `maxRetries: 0`: as tentativas são controladas em `callVendor`, junto do circuit breaker.
		this.client = client ?? new OpenAI({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: 0 })
	}

	async generateText(request: AiTextRequest): Promise<AiTextResult> {
		const model = this.config.models[request.operation]
		const response = await callVendor({
			vendor: this.name,
			breaker: openAiCircuitBreaker,
			isConnectionError: (error) => error instanceof OpenAI.APIConnectionError,
			call: () =>
				this.client.chat.completions.create({
					model,
					messages: [
						...(request.instructions ? [{ role: 'system' as const, content: request.instructions }] : []),
						{ role: 'user', content: request.input },
					],
				}),
		})

		const choice = response.choices[0]
		if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') {
			throw new AiVendorError(this.name, 'refused')
		}
		const text = choice?.message?.content?.trim()
		if (!text) {
			throw new AiVendorError(this.name, 'empty')
		}

		return { text, vendor: this.name, model, tokenCost: response.usage?.total_tokens ?? 0 }
	}
}
