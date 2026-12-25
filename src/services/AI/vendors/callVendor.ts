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
	/** Erro sem status HTTP que vale repetir: conexão que caiu ou sobrecarga avisada no meio da resposta. */
	isTransientError: (error: unknown) => boolean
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
	/** O SDK já limita o silêncio depois da abertura, contando os sinais de vida que ele não repassa como evento. */
	sdkLimitsIdle?: boolean
	/** Anota o evento em `state` e devolve o trecho de texto que ele traz, se houver. */
	readEvent: (event: E, state: VendorStreamState) => string | null | undefined
}

type Attempt = {
	run: () => Promise<VendorAnswer>
	canRetry: () => boolean
	/** Consumo já cobrado e, quando a falha não é do pedido nem de fornecedor fora do ar, o motivo. */
	describeFailure?: () => { failure?: AiVendorFailure; tokenCost: number }
}

function readStatus(error: unknown): number | undefined {
	if (!error || typeof error !== 'object') return undefined
	const status = (error as { status?: unknown }).status
	return typeof status === 'number' ? status : undefined
}

/** Circuit breaker, tentativas e tradução dos erros, com ou sem resposta em partes. */
async function runVendor(options: VendorOptions, attempt: Attempt): Promise<AiTextResult> {
	const { vendor, model, breaker, isTransientError } = options
	const shouldRetry = (error: unknown): boolean => {
		if (!attempt.canRetry()) return false
		const status = readStatus(error)
		return status === undefined ? isTransientError(error) : isRetryableHttpStatus(status)
	}

	const ask = async (): Promise<VendorAnswer> => {
		try {
			return await retryWithJitter(attempt.run, { maxAttempts: MAX_ATTEMPTS, shouldRetry })
		} catch (error: unknown) {
			const { failure, tokenCost } = attempt.describeFailure?.() ?? {}
			const status = readStatus(error)
			const rejected = status !== undefined && REJECTED_REQUEST_STATUSES.has(status)
			throw new AiVendorError(vendor, failure ?? (rejected ? 'rejected' : 'unavailable'), {
				model,
				status,
				tokenCost,
			})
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
	const emptyState = (): VendorStreamState => ({
		inputTokens: 0,
		outputTokens: 0,
		refused: false,
		truncated: false,
		finished: false,
	})
	let state = emptyState()
	/** Consumo de uma tentativa que caiu antes do primeiro trecho. */
	let wastedTokens = 0
	let accepted = false
	let text = ''
	let consumerError: { cause: unknown } | undefined

	const deliver = (delta: string): void => {
		text += delta
		try {
			stream.onText(delta)
		} catch (cause: unknown) {
			consumerError = { cause }
			throw cause
		}
	}

	const open = async (): Promise<AsyncIterable<E>> => {
		accepted = true
		try {
			const events = await options.open(signal)
			if (options.sdkLimitsIdle) deadline.stop()
			return events
		} catch (error: unknown) {
			// Sem resposta por cancelamento, o fornecedor pode ter começado; com erro dele, não.
			accepted = signal.aborted
			throw error
		}
	}

	const countTokens = (): number => {
		if (!accepted) return wastedTokens
		const input = state.inputTokens || Math.ceil(options.inputChars / CHARS_PER_TOKEN)
		return wastedTokens + input + Math.max(state.outputTokens, Math.ceil(text.length / CHARS_PER_TOKEN))
	}

	const run = async (): Promise<VendorAnswer> => {
		wastedTokens += state.inputTokens + state.outputTokens
		state = emptyState()
		signal.throwIfAborted()
		for await (const event of await open()) {
			if (!options.sdkLimitsIdle) deadline.restart()
			const delta = options.readEvent(event, state)
			if (delta) deliver(delta)
		}
		// Os SDKs encerram a leitura em silêncio quando o sinal dispara ou o corpo acaba antes da hora.
		signal.throwIfAborted()
		if (!state.finished) throw new Error('AI stream ended early')
		return { ...state, text, tokenCost: countTokens() }
	}

	try {
		return await runVendor(options, {
			run,
			canRetry: () => !text && !signal.aborted,
			describeFailure: () => {
				const tokenCost = countTokens()
				if (stream.signal.aborted || consumerError) return { failure: 'cancelled', tokenCost }
				return { failure: text ? 'interrupted' : undefined, tokenCost }
			},
		})
	} catch (error: unknown) {
		// Defeito de quem recebe os trechos: não é culpa do fornecedor e precisa aparecer como é.
		throw consumerError ? consumerError.cause : error
	} finally {
		deadline.stop()
	}
}
