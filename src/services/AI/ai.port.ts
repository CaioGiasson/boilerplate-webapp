import type { AiVendorName } from '@/config/env'
import type {
	AiCallContext,
	AiLogEntry,
	AiPrompt,
	AiTextRequest,
	AiTextResult,
	ClassifyInput,
	SummarizeOptions,
} from '@/services/AI/ai.types'

/**
 * Fornecedor de modelo (Anthropic, OpenAI). Só chama a API e devolve o resultado; não monta prompt nem grava log.
 * Falha sai como `AiVendorError`, que diz se vale tentar o próximo fornecedor.
 */
export interface AiVendorPort {
	readonly name: AiVendorName
	generateText(request: AiTextRequest): Promise<AiTextResult>
}

/** Registro de auditoria de chamadas (`AiLog`). */
export interface AiLogRecorderPort {
	record(entry: AiLogEntry): Promise<void>
}

/** Decide se o recurso de IA está ligado (feature flag). */
export interface AiGatePort {
	isEnabled(): Promise<boolean>
}

/** Fachada usada pelos use cases. Nunca importar o SDK do fornecedor fora de `vendors/`. */
export interface AiPort {
	/** Regras em `instructions`; texto do usuário só em `input`, de preferência com `fenceUserText`. */
	generateText(prompt: AiPrompt, context?: AiCallContext): Promise<string>
	summarize(text: string, options?: SummarizeOptions): Promise<string>
	generateTitle(messages: string[], context?: AiCallContext): Promise<string>
	/** Nota de 0 a 100 de o texto atender ao critério. */
	classify(input: ClassifyInput, context?: AiCallContext): Promise<number>
}
