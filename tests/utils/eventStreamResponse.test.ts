/** @jest-environment node */
import { NextRequest } from 'next/server'
import { ConflictError, ServiceUnavailableError } from '@/errors'
import { readEventStream, type StreamedEvent } from '@/lib/readEventStream'
import { eventStreamResponse, HEARTBEAT_INTERVAL_MS, type EventStreamConnection } from '@/utils/eventStreamResponse'

function request(signal?: AbortSignal) {
	return new NextRequest('http://localhost/api', { method: 'POST', signal })
}

async function collect(response: Response): Promise<StreamedEvent[]> {
	const events: StreamedEvent[] = []
	for await (const event of readEventStream(response)) events.push(event)
	return events
}

describe('eventStreamResponse', () => {
	afterEach(() => {
		jest.useRealTimers()
	})

	it('manda os eventos e termina com done, sem compressão nem buffer de proxy', async () => {
		const response = await eventStreamResponse(request(), async ({ send }) => {
			send('delta', { text: 'linha 1\n\nlinha 2 ação' })
			return { summary: 'fim' }
		})

		expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8')
		expect(response.headers.get('cache-control')).toContain('no-transform')
		expect(response.headers.get('x-accel-buffering')).toBe('no')
		await expect(collect(response)).resolves.toEqual([
			{ event: 'delta', data: { text: 'linha 1\n\nlinha 2 ação' } },
			{ event: 'done', data: { summary: 'fim' } },
		])
	})

	it('falha antes do primeiro evento sobe para o handleRoute, que responde com o status dela', async () => {
		await expect(
			eventStreamResponse(request(), async () => {
				throw new ServiceUnavailableError('AI is disabled')
			})
		).rejects.toMatchObject({ statusCode: 503 })
	})

	it('falha depois do primeiro evento vira o evento error, sem detalhe interno', async () => {
		const fail = (error: Error) =>
			eventStreamResponse(request(), async ({ send }) => {
				send('delta', {})
				throw error
			}).then(collect)

		expect((await fail(new ServiceUnavailableError('fora')))[1]).toEqual({
			event: 'error',
			data: { success: false, message: 'fora', code: 'SERVICE_UNAVAILABLE', statusCode: 503 },
		})
		expect((await fail(new ConflictError('x', 'OWN_CODE', { limit: 3 })))[1]).toEqual({
			event: 'error',
			data: { success: false, message: 'x', code: 'OWN_CODE', data: { limit: 3 }, statusCode: 409 },
		})
		expect((await fail(new Error('segredo')))[1]).toEqual({
			event: 'error',
			data: { success: false, message: 'Internal server error', code: 'INTERNAL_ERROR', statusCode: 500 },
		})
	})

	it('manda sinal de vida a cada 15 s, também antes do primeiro evento', async () => {
		jest.useFakeTimers()
		let finish!: (value: unknown) => void
		const pending = eventStreamResponse(request(), () => new Promise((resolve) => (finish = resolve)))

		await jest.advanceTimersByTimeAsync(HEARTBEAT_INTERVAL_MS * 2)
		const response = await pending
		finish({})

		await expect(response.text()).resolves.toBe(': ping\n\n: ping\n\nevent: done\ndata: {}\n\n')
		expect(jest.getTimerCount()).toBe(0)
	})

	it.each(['a conexão cair', 'o leitor desistir'])('avisa quem produz quando %s', async (reason) => {
		const client = new AbortController()
		let connection!: EventStreamConnection
		const response = await eventStreamResponse(request(client.signal), (opened) => {
			connection = opened
			opened.send('delta', {})
			return new Promise((resolve) => opened.signal.addEventListener('abort', resolve))
		})

		if (reason === 'a conexão cair') client.abort()
		else await response.body!.cancel()

		expect(connection.signal.aborted).toBe(true)
		expect(() => connection.send('delta', {})).not.toThrow()
	})
})

describe('readEventStream', () => {
	it('junta evento partido entre pedaços da rede e ignora comentários', async () => {
		const bytes = new TextEncoder().encode(': ping\n\nevent: delta\ndata: {"text":"ação"}\n\n')
		const body = new ReadableStream({
			start(controller) {
				bytes.forEach((byte) => controller.enqueue(new Uint8Array([byte])))
				controller.close()
			},
		})

		await expect(collect(new Response(body))).resolves.toEqual([{ event: 'delta', data: { text: 'ação' } }])
	})

	it('parar de ler cancela a resposta', async () => {
		const cancel = jest.fn()
		const body = new ReadableStream({
			start: (controller) => controller.enqueue(new TextEncoder().encode('data: 1\n\n')),
			cancel,
		})

		for await (const event of readEventStream(new Response(body))) {
			expect(event).toEqual({ event: 'message', data: 1 })
			break
		}

		expect(cancel).toHaveBeenCalled()
	})
})
