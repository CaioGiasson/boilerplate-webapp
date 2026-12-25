import type { AiVendorName } from '@/config/env'
import { AiVendorError } from '@/services/AI/AiVendorError'
import { CircuitOpenError, type CircuitBreaker } from '@/utils/circuitBreaker'
import { isRetryableHttpStatus, retryWithJitter } from '@/utils/retryWithJitter'

const MAX_ATTEMPTS = 2
/** O pedido em si está errado: repetir, aqui ou em outro fornecedor, não resolve. */
const REJECTED_REQUEST_STATUSES = new Set([400, 413, 422])

type VendorCallOptions<T> = {
	vendor: AiVendorName
	breaker: CircuitBreaker
	/** Queda de conexão ou prazo estourado, pela classe de erro do SDK. */
	isConnectionError: (error: unknown) => boolean
	call: () => Promise<T>
}

function readStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined
	const status = (error as { status?: unknown }).status
	return typeof status === 'number' ? status : undefined
}

/** Chama o SDK com circuit breaker e até 2 tentativas (429, 5xx e conexão) e traduz a falha em `AiVendorError`. */
export async function callVendor<T>({ vendor, breaker, isConnectionError, call }: VendorCallOptions<T>): Promise<T> {
	const shouldRetry = (error: unknown): boolean => {
		const status = readStatus(error)
		return status === undefined ? isConnectionError(error) : isRetryableHttpStatus(status)
	}

	try {
		return await breaker.execute(() => retryWithJitter(call, { maxAttempts: MAX_ATTEMPTS, shouldRetry }))
	} catch (error: unknown) {
		const status = readStatus(error)
		if (status !== undefined) {
			throw new AiVendorError(vendor, REJECTED_REQUEST_STATUSES.has(status) ? 'rejected' : 'unavailable', status)
		}
		if (error instanceof CircuitOpenError || isConnectionError(error)) {
			throw new AiVendorError(vendor, 'unavailable')
		}
		throw error
	}
}
