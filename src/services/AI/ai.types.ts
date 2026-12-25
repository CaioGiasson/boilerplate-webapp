import type { AiVendorName } from '@/config/env'
import type { AiOperation } from '@/constants/ai'

/** Quem e o quê motivou a chamada; vai para o `AiLog`. */
export type AiCallContext = {
	userId?: string
	contextId?: string
}

export type AiPrompt = {
	/** Regras escritas por nós, enviadas como mensagem de sistema. Texto do usuário nunca entra aqui. */
	instructions?: string
	input: string
}

export type AiTextRequest = AiPrompt & {
	/** Escolhe o modelo configurado para a função. */
	operation: AiOperation
}

export type AiTextResult = {
	text: string
	vendor: AiVendorName
	model: string
	tokenCost: number
	/** O modelo parou no teto de saída: o texto está incompleto. */
	truncated: boolean
}

/** Pede a resposta em partes, conforme o modelo escreve. */
export type AiStream = {
	/** Cada trecho novo. O texto oficial é o devolvido no fim. */
	onText: (delta: string) => void
	/** Quem pediu foi embora: a geração para e deixa de ser cobrada. */
	signal: AbortSignal
}

export type AiLogEntry = {
	userId?: string
	contextId?: string
	query: string
	vendor: string
	model: string
	prompt: string
	response: string
	tokenCost: number
	latencyMs: number
}

export type SummarizeOptions = AiCallContext & {
	maxChars?: number
	stream?: AiStream
}

export type ClassifyInput = {
	text: string
	/** Critério avaliado, em linguagem natural (ex.: "a mensagem pede suporte técnico"). Escrito por nós, não pelo usuário. */
	criteria: string
}
