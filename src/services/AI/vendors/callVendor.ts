import type { AiVendorName } from '@/config/env'
import { AiVendorError, type AiVendorFailure } from '@/services/AI/AiVendorError'
import type { AiStream, AiTextResult } from '@/services/AI/ai.types'
import type { CircuitBreaker } from '@/utils/circuitBreaker'
import { createIdleDeadline } from '@/utils/idleDeadline'
import { isRetryableHttpStatus, retryWithJitter } from '@/utils/retryWithJitter'

const MAX_ATTEMPTS = 2
/** O pedido em si está errado: repetir, aqui ou em outro fornecedor, não resolve. */
const REJECTED_REQUEST_STATUSES = new Set([400, 413, 422])
/** Aproximação para respostas interrompidas, em que o fornecedor não chega a informar o consumo. */
const CHARS_PER_TOKEN = 4

export type VendorAnswer = {
	text: string
	tokenCost: number
	refused: boolean
	truncated: boolean
}

/** O que os eventos do fornecedor informaram até agora. */
export type VendorStreamState = {
	inputTokens: number
	outputTokens: number
	refused: boolean
	truncated: boolean
	/** O fornecedor avisou que terminou. Sem isso, a conexão caiu no meio. */
	finished: boolean
}

type VendorOptions = {
	vendor: AiVendorName
	model: string
	timeoutMs: number
	breaker: CircuitBreaker
	/** Queda de conexão, pela classe de erro do SDK. */
	isConnectionError: (error: unknown) => boolean
}

type VendorCallOptions<T> = VendorOptions & {
	/** `signal` cobre a leitura do corpo, que o prazo do SDK pode não cobrir. */
	call: (signal: AbortSignal) => Promise<T>
	readAnswer: (response: T) => VendorAnswer
}

type VendorStreamOptions<E> = VendorOptions & {
	/** Tamanho do prompt, para estimar o consumo de uma resposta interrompida. */
	inputChars: number
	open: (signal: AbortSignal) => Promise<AsyncIterable<E>>
	/** Anota o evento em `state` e devolve o trecho de texto que ele traz, se houver. */
	readEvent: (event: E, state: VendorStreamState) => string | null | undefined
}

type Attempt = {
	run: () => Promise<VendorAnswer>
	canRetry: () => boolean
	/** Motivo e consumo quando a falha não é do pedido nem de fornecedor fora do ar. */
	describeFailure?: () => { failure: AiVendorFailure; tokenCost: number } | undefined
}

function readStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined
	const status = (error as { status?: unknown }).status
	return typeof status === 'number' ? status : undefined
}

/** Circuit breaker, tentativas e tradução dos erros, com ou sem resposta em partes. */
async function runVendor(options: VendorOptions, attempt: Attempt): Promise<AiTextResult> {
	const { vendor, model, breaker, isConnectionError } = options
	const shouldRetry = (error: unknown): boolean => {
		if (!attempt.canRetry()) return false
		const status = readStatus(error)
		return status === undefined ? isConnectionError(error) : isRetryableHttpStatus(status)
	}

	const ask = async (): Promise<VendorAnswer> => {
		try {
			return await retryWithJitter(attempt.run, { maxAttempts: MAX_ATTEMPTS, shouldRetry })
		} catch (error: unknown) {
			const described = attempt.describeFailure?.()
			if (described) {
				throw new AiVendorError(vendor, described.failure, { model, tokenCost: described.tokenCost })
			}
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

	const { tokenCost, refused, truncated } = answer
	const text = answer.text.trim()
	if (refused || !text) {
		throw new AiVendorError(vendor, refused ? 'refused' : 'empty', { model, tokenCost })
	}
	return { text, vendor, model, tokenCost, truncated }
}

/**
 * Pede o texto com circuit breaker, um prazo só para tudo e até 2 tentativas (429, 5xx e conexão).
 * Toda falha sai como `AiVendorError`: nenhum erro do SDK passa adiante, porque pode citar a conversa.
 */
export async function callVendor<T>(options: VendorCallOptions<T>): Promise<AiTextResult> {
	const signal = AbortSignal.timeout(options.timeoutMs)
	return runVendor(options, {
		run: async () => options.readAnswer(await options.call(signal)),
		canRetry: () => !signal.aborted,
	})
}

/**
 * Como `callVendor`, com o texto entregue em partes. O prazo recomeça a cada evento, então uma resposta longa não é
 * cortada enquanto o fornecedor escreve. A nova tentativa só acontece antes do primeiro trecho.
 */
export async function streamVendor<E>(options: VendorStreamOptions<E>, stream: AiStream): Promise<AiTextResult> {
	const deadline = createIdleDeadline(options.timeoutMs)
	const signal = AbortSignal.any([deadline.signal, stream.signal])
	let called = false
	let text = ''
	let state: VendorStreamState

	const run = async (): Promise<VendorAnswer> => {
		state = { inputTokens: 0, outputTokens: 0, refused: false, truncated: false, finished: false }
		signal.throwIfAborted()
		called = true
		for await (const event of await options.open(signal)) {
			deadline.restart()
			const delta = options.readEvent(event, state)
			if (delta) {
				text += delta
				stream.onText(delta)
			}
		}
		// Os SDKs encerram a leitura em silêncio quando o sinal dispara ou o corpo acaba antes da hora.
		signal.throwIfAborted()
		if (!state.finished) throw new Error('AI stream ended early')
		return { ...state, text, tokenCost: state.inputTokens + state.outputTokens }
	}

	const estimateTokens = (): number => {
		if (!called) return 0
		const input = state.inputTokens || Math.ceil(options.inputChars / CHARS_PER_TOKEN)
		return input + Math.max(state.outputTokens, Math.ceil(text.length / CHARS_PER_TOKEN))
	}

	try {
		return await runVendor(options, {
			run,
			canRetry: () => !text && !signal.aborted,
			describeFailure: () => {
				if (stream.signal.aborted) return { failure: 'cancelled', tokenCost: estimateTokens() }
				return text ? { failure: 'interrupted', tokenCost: estimateTokens() } : undefined
			},
		})
	} finally {
		deadline.stop()
	}
}
