import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'
import { ValidationError } from '@/errors'
import type { AiPort } from '@/services/AI/ai.port'
import type { AiStream } from '@/services/AI/ai.types'

type Input = {
	userId: string
	text: string
	/** Entrega o resumo em partes; o `summary` devolvido no fim é o oficial. */
	stream?: AiStream
}

type Output = {
	summary: string
}

/**
 * Exemplo de use case com IA (ADR-012), usado por `POST /api/v1/ai/summaries`. Serve de modelo para os próximos:
 * `transactional = false`, porque a chamada ao fornecedor nunca fica dentro de `$transaction` (ADR-007).
 */
export default class SummarizeText extends UseCaseMasterPort<Input, Output> {
	private aiService: AiPort

	constructor(aiService: AiPort) {
		super()
		this.aiService = aiService
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) {
			throw new ValidationError('User id is required')
		}
		if (!input.text?.trim()) {
			throw new ValidationError('Text is required')
		}
	}

	async execute(input: Input): Promise<Output> {
		const summary = await this.aiService.summarize(input.text, { userId: input.userId, stream: input.stream })
		return { summary }
	}
}
