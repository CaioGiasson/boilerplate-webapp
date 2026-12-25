export type ApiErrorKind = 'timeout' | 'unauthorized' | 'server' | 'network' | 'generic'

export type ApiErrorMessages = {
	timeout: string
	unauthorized: string
	server: string
	network: string
	generic: string
}

type ApiEnvelope<T> = {
	success: boolean
	message: string
	data?: T
	code?: string
}

export class ApiClientError extends Error {
	readonly code: string
	readonly kind: ApiErrorKind
	readonly status?: number
	/** O `data` da resposta de erro, como veio: confira o formato antes de usar. */
	readonly data?: unknown

	constructor(message: string, code = 'UNKNOWN', kind: ApiErrorKind = 'generic', status?: number, data?: unknown) {
		super(message)
		this.name = 'ApiClientError'
		this.code = code
		this.kind = kind
		this.status = status
		this.data = data
	}
}

export function kindFromHttpStatus(status: number): ApiErrorKind {
	if (status === 401 || status === 403) return 'unauthorized'
	if (status >= 500) return 'server'
	return 'generic'
}

export function classifyThrownError(error: unknown): ApiErrorKind {
	if (error instanceof ApiClientError) return error.kind
	if (error instanceof DOMException && error.name === 'AbortError') return 'timeout'
	if (error instanceof TypeError) return 'network'
	return 'generic'
}

export function resolveApiErrorMessage(error: unknown, messages: ApiErrorMessages, fallback?: string): string {
	if (error instanceof ApiClientError) {
		if (error.kind !== 'generic') {
			return messages[error.kind]
		}
		if (error.message && error.message !== 'Request failed') {
			return error.message
		}
	}

	const kind = classifyThrownError(error)
	if (kind !== 'generic') {
		return messages[kind]
	}

	return fallback ?? messages.generic
}

/** 403 do login restrito (`npm run restrict-login`): a tela explica o motivo, em vez de culpar a senha ou o código. */
export const isLoginRestrictedError = (error: unknown): boolean =>
	error instanceof ApiClientError && error.code === 'LOGIN_RESTRICTED'

/** 403 de conta banida (`ACCOUNT_BANNED`): a página que explica o motivo e recebe o recurso. `null` para outro erro. */
export function appealPathFromError(error: unknown): string | null {
	if (!(error instanceof ApiClientError) || error.code !== 'ACCOUNT_BANNED') return null
	const token = (error.data as { appealToken?: unknown } | undefined)?.appealToken
	return typeof token === 'string' ? `/appeal?token=${encodeURIComponent(token)}` : null
}

export type ApiErrorToastFn = (options: { variant: 'error'; title: string }) => void

export function notifyApiError(
	error: unknown,
	options: { toast: ApiErrorToastFn; messages: ApiErrorMessages; fallback?: string }
): string {
	const message = resolveApiErrorMessage(error, options.messages, options.fallback)
	options.toast({ variant: 'error', title: message })
	return message
}

export async function fetchApi(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
	try {
		return await fetch(input, init)
	} catch (error) {
		if (error instanceof DOMException && error.name === 'AbortError') {
			throw new ApiClientError('Request timed out', 'TIMEOUT', 'timeout')
		}
		throw new ApiClientError('Network error', 'NETWORK', 'network')
	}
}

export async function parseApiResponse<T>(response: Response): Promise<T> {
	let payload: ApiEnvelope<T>
	try {
		payload = (await response.json()) as ApiEnvelope<T>
	} catch {
		throw new ApiClientError('Request failed', 'PARSE_ERROR', kindFromHttpStatus(response.status), response.status)
	}

	if (!response.ok || !payload.success) {
		const kind = kindFromHttpStatus(response.status)
		throw new ApiClientError(
			payload.message || 'Request failed',
			payload.code ?? 'UNKNOWN',
			kind,
			response.status,
			payload.data
		)
	}

	return payload.data as T
}
