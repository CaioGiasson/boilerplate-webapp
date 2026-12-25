import type { AiVendorName } from '@/config/env'
import { AiVendorError } from '@/services/AI/AiVendorError'
import type { AiTextResult } from '@/services/AI/ai.types'
import type { CircuitBreaker } from '@/utils/circuitBreaker'
import { isRetryableHttpStatus, retryWithJitter } from '@/utils/retryWithJitter'

const MAX_ATTEMPTS = 2
/** O pedido em si está errado: repetir, aqui ou em outro fornecedor, não resolve. */
const REJECTED_REQUEST_STATUSES = new Set([400, 413, 422])

export type VendorAnswer = {
	text: string
	tokenCost: number
	refused: boolean
	truncated: boolean
}

type VendorCallOptions<T> = {
	vendor: AiVendorName
	model: string
	timeoutMs: number
	breaker: CircuitBreaker
	/** Queda de conexão, pela classe de erro do SDK. */
	isConnectionError: (error: unknown) => boolean
	/** `signal` cobre a leitura do corpo, que o prazo do SDK pode não cobrir. */
	call: (signal: AbortSignal) => Promise<T>
	readAnswer: (response: T) => VendorAnswer
}

function readStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined
	const status = (error as { status?: unknown }).status
	return typeof status === 'number' ? status : undefined
}

/**
 * Pede o texto com circuit breaker, um prazo só para tudo e até 2 tentativas (429, 5xx e conexão).
 * Toda falha sai como `AiVendorError`: nenhum erro do SDK passa adiante, porque pode citar a conversa.
 */
export async function callVendor<T>(options: VendorCallOptions<T>): Promise<AiTextResult> {
	const { vendor, model, breaker, isConnectionError } = options
	const signal = AbortSignal.timeout(options.timeoutMs)
	const shouldRetry = (error: unknown): boolean => {
		if (signal.aborted) return false
		const status = readStatus(error)
		return status === undefined ? isConnectionError(error) : isRetryableHttpStatus(status)
	}

	const ask = async (): Promise<VendorAnswer> => {
		try {
			const response = await retryWithJitter(() => options.call(signal), {
				maxAttempts: MAX_ATTEMPTS,
				shouldRetry,
			})
			return options.readAnswer(response)
		} catch (error: unknown) {
			const status = readStatus(error)
			const rejected = status !== undefined && REJECTED_REQUEST_STATUSES.has(status)
			throw new AiVendorError(vendor, rejected ? 'rejected' : 'unavailable', { model, status })
		}
	}

	let answer: VendorAnswer
	try {
		answer = await breaker.execute(ask)
	} catch (error: unknown) {
		// Circuito aberto: o fornecedor nem foi chamado.
		throw error instanceof AiVendorError ? error : new AiVendorError(vendor, 'unavailable', { model })
	}

	const { text, tokenCost, refused, truncated } = answer
	if (refused || !text) {
		throw new AiVendorError(vendor, refused ? 'refused' : 'empty', { model, tokenCost })
	}
	return { text, vendor, model, tokenCost, truncated }
}
