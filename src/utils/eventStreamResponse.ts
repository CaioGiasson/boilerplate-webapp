import { NextRequest, NextResponse } from 'next/server'
import { AppError } from '@/errors'
import { getRequestId } from '@/lib/requestContext'
import ErrorManager from '@/managers/Error.manager'
import ApiPresenter from '@/utils/Api.presenter'

/** Proxies fecham a conexão que fica muda (nginx: 60 s). */
export const HEARTBEAT_INTERVAL_MS = 15_000
/** Comentário SSE: o cliente ignora. */
const HEARTBEAT = ': ping\n\n'

const EVENT_STREAM_HEADERS = {
	'Content-Type': 'text/event-stream; charset=utf-8',
	// `no-transform` impede que a compressão do Next ou de um proxy segure os eventos.
	'Cache-Control': 'no-store, no-transform',
	// Desliga o buffer do nginx só nesta resposta.
	'X-Accel-Buffering': 'no',
}

export type EventStreamConnection = {
	send: (event: string, data: unknown) => void
	/** Dispara quando o cliente vai embora: repasse a tudo o que custa dinheiro ou tempo. */
	signal: AbortSignal
}

const formatEvent = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

function presentError(error: unknown) {
	const requestId = getRequestId()
	return error instanceof AppError
		? { ...ApiPresenter.error(error, requestId), statusCode: error.statusCode }
		: { ...ApiPresenter.unknownError(undefined, requestId), statusCode: 500 }
}

/**
 * Responde em Server-Sent Events: o que `run` mandar por `send`, depois `done` com o que ela devolver, ou `error`
 * com o envelope de erro da API e o `statusCode`. Use dentro de `handleRoute`: falha antes do primeiro evento, nos
 * primeiros 15 s, vira a resposta de erro comum, com o status HTTP dela. Depois disso a conexão já foi aberta com 200.
 */
export async function eventStreamResponse(
	request: NextRequest,
	run: (connection: EventStreamConnection) => Promise<unknown>
): Promise<NextResponse> {
	const encoder = new TextEncoder()
	const client = new AbortController()
	const leave = () => client.abort()
	if (request.signal.aborted) leave()
	request.signal.addEventListener('abort', leave, { once: true })

	let controller!: ReadableStreamDefaultController<Uint8Array>
	let cancelled = false
	const body = new ReadableStream<Uint8Array>({
		start: (created) => void (controller = created),
		cancel: () => {
			cancelled = true
			leave()
		},
	})

	let started = false
	let markStarted!: () => void
	const start = new Promise<void>((resolve) => {
		markStarted = resolve
	})
	const write = (chunk: string) => {
		started = true
		markStarted()
		if (!cancelled) controller.enqueue(encoder.encode(chunk))
	}
	const heartbeat = setInterval(() => write(HEARTBEAT), HEARTBEAT_INTERVAL_MS)

	const finished = run({ send: (event, data) => write(formatEvent(event, data)), signal: client.signal })
		.then((result) => write(formatEvent('done', result)))
		.catch((error: unknown) => {
			if (!started) throw error
			ErrorManager.log(error as Error)
			write(formatEvent('error', presentError(error)))
		})
		.finally(() => {
			clearInterval(heartbeat)
			request.signal.removeEventListener('abort', leave)
			if (!cancelled) controller.close()
		})

	await Promise.race([start, finished])
	return new NextResponse(body, { status: 200, headers: EVENT_STREAM_HEADERS })
}
