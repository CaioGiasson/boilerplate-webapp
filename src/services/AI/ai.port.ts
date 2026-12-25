import type { AiVendorName } from '@/config/env'
import type {
	AiCallContext,
	AiLogEntry,
	AiPrompt,
	AiStream,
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
	/** Depois do primeiro trecho entregue não há nova tentativa: ela repetiria o que a pessoa já leu. */
	streamText(request: AiTextRequest, stream: AiStream): Promise<AiTextResult>
}

/** Registro de auditoria de chamadas (`AiLog`). */
export interface AiLogRecorderPort {
	record(entry: AiLogEntry): Promise<void>
}

/** Limite de uso por pessoa. */
export interface AiQuotaPort {
	/** Lança `TooManyRequestsError` quando a pessoa já usou o que podia. */
	assertAvailable(userId: string): Promise<void>
}

/** Decide se o recurso de IA está ligado (feature flag). */
export interface AiGatePort {
	isEnabled(): Promise<boolean>
}

/**
 * Fachada usada pelos use cases. Nunca importar o SDK do fornecedor fora de `vendors/`.
 * Com `stream`, cancelar não é erro: a promessa resolve com o texto entregue até ali.
 */
export interface AiPort {
	/** Regras em `instructions`; texto do usuário só em `input`, de preferência com `fenceUserText`. */
	generateText(prompt: AiPrompt, context?: AiCallContext, stream?: AiStream): Promise<string>
	summarize(text: string, options?: SummarizeOptions): Promise<string>
	generateTitle(messages: string[], context?: AiCallContext): Promise<string>
	/** Nota de 0 a 100 de o texto atender ao critério. */
	classify(input: ClassifyInput, context?: AiCallContext): Promise<number>
}
