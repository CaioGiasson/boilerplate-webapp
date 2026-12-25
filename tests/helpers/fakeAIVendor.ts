import type { AiLogRecorderPort, AiVendorPort } from '@/services/AI/ai.port'
import type { AiLogEntry, AiStream, AiTextRequest, AiTextResult } from '@/services/AI/ai.types'

/** Vendor falso: devolve `text` fixo (ou o resultado de `respond`) e guarda os pedidos recebidos. */
export class FakeAIVendor implements AiVendorPort {
	readonly name = 'openai'
	readonly requests: AiTextRequest[] = []

	constructor(
		private readonly respond: (request: AiTextRequest) => Promise<AiTextResult> | AiTextResult = () => ({
			text: 'resposta',
			vendor: 'openai',
			model: 'fake-model',
			tokenCost: 7,
			truncated: false,
		})
	) {}

	async generateText(request: AiTextRequest): Promise<AiTextResult> {
		this.requests.push(request)
		return this.respond(request)
	}

	async streamText(request: AiTextRequest, stream: AiStream): Promise<AiTextResult> {
		const result = await this.generateText(request)
		stream.onText(result.text)
		return result
	}
}

export class FakeAiLogRecorder implements AiLogRecorderPort {
	readonly entries: AiLogEntry[] = []

	constructor(private readonly failWith?: Error) {}

	async record(entry: AiLogEntry): Promise<void> {
		if (this.failWith) throw this.failWith
		this.entries.push(entry)
	}
}
