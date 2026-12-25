export type StreamedEvent = { event: string; data: unknown }

function parseEvent(block: string): StreamedEvent | undefined {
	let event = 'message'
	const data: string[] = []
	for (const line of block.split('\n')) {
		if (line.startsWith('event:')) event = line.slice(6).trim()
		else if (line.startsWith('data:')) data.push(line.slice(5).trim())
	}
	return data.length > 0 ? { event, data: JSON.parse(data.join('\n')) } : undefined
}

/**
 * Lê no navegador a resposta de `eventStreamResponse`. O `EventSource` nativo não serve: só faz GET e reconecta
 * sozinho, repetindo o pedido. Para cancelar, aborte o `signal` passado ao `fetch`.
 */
export async function* readEventStream(response: Response): AsyncGenerator<StreamedEvent> {
	if (!response.body) return
	const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
	let buffer = ''
	try {
		for (;;) {
			const { done, value } = await reader.read()
			if (done) return
			buffer += value
			const blocks = buffer.split('\n\n')
			buffer = blocks.pop() ?? ''
			for (const block of blocks) {
				const event = parseEvent(block)
				if (event) yield event
			}
		}
	} finally {
		// Quem parou de ler (`break`) não quer mais a resposta.
		await reader.cancel().catch(() => undefined)
	}
}
