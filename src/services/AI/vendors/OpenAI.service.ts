import OpenAI from 'openai'
import type { AiVendorConfig } from '@/config/env'
import type { AiVendorPort } from '@/services/AI/ai.port'
import type { AiStream, AiTextRequest, AiTextResult } from '@/services/AI/ai.types'
import { callVendor, streamVendor, type VendorStreamState } from '@/services/AI/vendors/callVendor'
import { openAiCircuitBreaker } from '@/services/resilience/externalBreakers'

function readEvent(
	{ choices, usage }: OpenAI.ChatCompletionChunk,
	state: VendorStreamState
): string | null | undefined {
	// O consumo vem num último evento, sem `choices`.
	if (usage) {
		state.inputTokens = usage.prompt_tokens
		state.outputTokens = usage.completion_tokens
	}
	const choice = choices.at(0)
	if (!choice) return undefined
	if (choice.delta.refusal || choice.finish_reason === 'content_filter') state.refused = true
	if (choice.finish_reason) {
		state.finished = true
		state.truncated = choice.finish_reason === 'length'
	}
	return choice.delta.content
}

export default class OpenAIService implements AiVendorPort {
	readonly name = 'openai'
	private readonly client: OpenAI

	constructor(
		private readonly config: AiVendorConfig,
		client?: OpenAI
	) {
		// Tentativas e prazo ficam em `callVendor`. `logLevel` fixo: o SDK escreve trechos da conversa no console, em
		// debug e também quando um evento chega corrompido.
		this.client =
			client ?? new OpenAI({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: 0, logLevel: 'off' })
	}

	async generateText(request: AiTextRequest): Promise<AiTextResult> {
		return callVendor({
			...this.vendorOptions(request),
			call: (signal) => this.client.chat.completions.create(this.buildParams(request), { signal }),
			readAnswer: ({ choices: [choice], usage }) => ({
				text: choice.message.content ?? '',
				tokenCost: usage?.total_tokens ?? 0,
				refused: Boolean(choice.message.refusal) || choice.finish_reason === 'content_filter',
				truncated: choice.finish_reason === 'length',
			}),
		})
	}

	async streamText(request: AiTextRequest, stream: AiStream): Promise<AiTextResult> {
		return streamVendor(
			{
				...this.vendorOptions(request),
				inputChars: (request.instructions?.length ?? 0) + request.input.length,
				open: (signal) =>
					this.client.chat.completions.create(
						{ ...this.buildParams(request), stream: true, stream_options: { include_usage: true } },
						{ signal }
					),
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
			breaker: openAiCircuitBreaker,
			isConnectionError: (error: unknown) => error instanceof OpenAI.APIConnectionError,
		} as const
	}

	private buildParams({ operation, instructions, input }: AiTextRequest) {
		return {
			model: this.config.models[operation],
			messages: [
				...(instructions ? [{ role: 'system' as const, content: instructions }] : []),
				{ role: 'user' as const, content: input },
			],
		}
	}
}
