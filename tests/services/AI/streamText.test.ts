import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getAiConfig } from '@/config/env'
import LogManager from '@/managers/Log.manager'
import { createVendors } from '@/services/AI/AI.service'
import { generateWithFallback } from '@/services/AI/generateWithFallback'
import { anthropicCircuitBreaker, resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

const REQUEST = { operation: 'summarize', instructions: 'regras', input: 'conversa sigilosa' } as const
const TIMEOUT_MS = 300

type Vendor = 'anthropic' | 'openai'

const EVENTS = {
	anthropic: {
		open: [
			{ type: 'message_start', message: { usage: { input_tokens: 5, cache_read_input_tokens: 2 } } },
			{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
		],
		text: (text: string): object => ({
			type: 'content_block_delta',
			index: 0,
			delta: { type: 'text_delta', text },
		}),
		close: [
			{ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } },
			{ type: 'message_stop' },
		],
	},
	openai: {
		open: [{ choices: [{ delta: { role: 'assistant', content: '' }, finish_reason: null }] }],
		text: (content: string): object => ({ choices: [{ delta: { content }, finish_reason: null }] }),
		close: [
			{ choices: [{ delta: {}, finish_reason: 'stop' }] },
			{ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } },
		],
	},
}

class VendorReply {
	constructor(
		readonly vendor: Vendor,
		readonly response: ServerResponse
	) {}

	fail(status: number): void {
		this.response.writeHead(status, { 'content-type': 'application/json' })
		this.response.end(JSON.stringify({ error: { message: REQUEST.input } }))
	}

	open(): void {
		this.response.writeHead(200, { 'content-type': 'text/event-stream' })
		EVENTS[this.vendor].open.forEach((event) => this.write(event))
	}

	write(event: object): void {
		const { type } = event as { type?: string }
		this.raw(`${type ? `event: ${type}\n` : ''}data: ${JSON.stringify(event)}\n\n`)
	}

	raw(chunk: string): void {
		this.response.write(chunk)
	}

	text(text: string): void {
		this.write(EVENTS[this.vendor].text(text))
	}

	close(): void {
		EVENTS[this.vendor].close.forEach((event) => this.write(event))
		this.response.end()
	}

	answer(...parts: string[]): void {
		this.open()
		parts.forEach((part) => this.text(part))
		this.close()
	}
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Os SDKs de verdade contra um servidor local que faz o papel dos dois fornecedores. */
describe('resposta da IA em partes', () => {
	let server: Server
	let calls: Vendor[]
	let reply: (answer: VendorReply, call: number) => unknown
	let logged: unknown[][]
	const originalEnv = process.env

	beforeEach(async () => {
		resetExternalBreakersForTests()
		calls = []
		server = createServer((request, response) => {
			request.resume()
			const vendor = request.url!.startsWith('/anthropic') ? 'anthropic' : 'openai'
			calls.push(vendor)
			void reply(new VendorReply(vendor, response), calls.length)
		})
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
		const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
		process.env = {
			...originalEnv,
			ANTHROPIC_BASE_URL: `${origin}/anthropic`,
			OPENAI_BASE_URL: `${origin}/openai/v1`,
		}
		logged = []
		for (const level of ['info', 'warn', 'error'] as const) {
			jest.spyOn(LogManager, level).mockImplementation((...line) => void logged.push(line))
		}
	})

	afterEach(async () => {
		process.env = originalEnv
		jest.restoreAllMocks()
		server.closeAllConnections()
		await new Promise((resolve) => server.close(resolve))
	})

	function ask(provider: string, onText?: (text: string, client: AbortController) => void) {
		const vendors = createVendors(
			getAiConfig({
				AI_PROVIDER: provider,
				ANTHROPIC_API_KEY: 'a',
				OPENAI_API_KEY: 'b',
				AI_TIMEOUT_MS: String(TIMEOUT_MS),
			} as never)
		)
		const client = new AbortController()
		const parts: string[] = []
		const charged: Array<[string, number | undefined]> = []
		const result = generateWithFallback(vendors, REQUEST, {
			stream: {
				signal: client.signal,
				onText: (text) => {
					parts.push(text)
					onText?.(text, client)
				},
			},
			onCharged: async (error) => void charged.push([error.vendor, error.tokenCost]),
		})
		return { result, parts, client, charged }
	}

	const orders = [
		['anthropic', 'openai'],
		['openai', 'anthropic'],
	] as const

	describe.each(orders)('com %s primeiro', (first, second) => {
		it('entrega cada trecho na ordem e devolve o texto inteiro com o consumo', async () => {
			reply = (answer) => answer.answer('Olá', ', ', 'mundo ')

			const { result, parts } = ask(first)

			await expect(result).resolves.toMatchObject({
				text: 'Olá, mundo',
				vendor: first,
				tokenCost: 10,
				truncated: false,
			})
			expect(parts).toEqual(['Olá', ', ', 'mundo '])
		})

		it.each([
			['erro 500', (answer: VendorReply) => answer.fail(500)],
			['silêncio', (answer: VendorReply) => answer.open()],
			['conexão cortada', (answer: VendorReply) => (answer.open(), answer.response.end())],
		])('%s antes do primeiro trecho: o outro fornecedor responde', async (_name, failure) => {
			reply = (answer) => (answer.vendor === first ? failure(answer) : answer.answer('reserva'))

			const { result, parts } = ask(`${first},${second}`)

			await expect(result).resolves.toMatchObject({ text: 'reserva', vendor: second })
			expect(parts).toEqual(['reserva'])
		})

		it.each([
			['conexão cortada', (answer: VendorReply) => answer.response.destroy()],
			['corpo encerrado sem o aviso de fim', (answer: VendorReply) => answer.response.end()],
			['silêncio', () => undefined],
		])('%s depois do primeiro trecho: nada é repetido', async (_name, failure) => {
			reply = async (answer) => {
				answer.open()
				answer.text('Começo')
				await wait(20)
				failure(answer)
			}

			const { result, parts } = ask(`${first},${second}`)

			await expect(result).rejects.toMatchObject({ failure: 'interrupted', tokenCost: expect.any(Number) })
			expect(parts).toEqual(['Começo'])
			expect(calls).toEqual([first])
		})

		it('resposta longa não é cortada enquanto o fornecedor escreve', async () => {
			reply = async (answer) => {
				answer.open()
				for (let part = 0; part < 6; part += 1) {
					await wait(TIMEOUT_MS / 3)
					answer.text(`${part}`)
				}
				answer.close()
			}

			await expect(ask(first).result).resolves.toMatchObject({ text: '012345' })
		})

		it('cancelar fecha a conexão com o fornecedor e não chama o outro', async () => {
			let closed!: () => void
			const vendorClosed = new Promise<void>((resolve) => (closed = resolve))
			reply = (answer) => {
				answer.response.on('close', closed)
				answer.open()
				answer.text('Começo')
			}

			const { result } = ask(`${first},${second}`, (_text, client) => client.abort())

			await expect(result).rejects.toMatchObject({ failure: 'cancelled', tokenCost: expect.any(Number) })
			await vendorClosed
			expect(calls).toEqual([first])
			expect(logged).toEqual([['AI call cancelled', expect.objectContaining({ vendor: first })]])
		})

		it('defeito de quem recebe os trechos aparece como é e não derruba o fornecedor', async () => {
			reply = (answer) => answer.answer('a', 'b')
			const bug = new TypeError('bug')

			for (let call = 0; call < 6; call += 1) {
				const { result } = ask(first, () => {
					throw bug
				})
				await expect(result).rejects.toBe(bug)
			}
			expect(calls).toHaveLength(6)
		})

		it('cancelar enquanto espera a nova tentativa não cobra nem chama ninguém', async () => {
			reply = (answer) => answer.fail(500)

			const { result, client, charged } = ask(`${first},${second}`)
			await wait(60)
			client.abort()

			await expect(result).rejects.toMatchObject({ failure: 'cancelled', tokenCost: 0 })
			expect(calls).toEqual([first])
			expect(charged).toEqual([])
		})

		it('evento corrompido não leva a conversa para o console nem para o log', async () => {
			const consoles = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
				jest.spyOn(console, level).mockImplementation()
			)
			reply = (answer) => {
				answer.open()
				answer.raw(`${first === 'anthropic' ? 'event: content_block_delta\n' : ''}data: {"sigilosa\n\n`)
			}

			await expect(ask(first).result).rejects.toMatchObject({ failure: 'unavailable', cause: undefined })
			expect(consoles.flatMap((spy) => spy.mock.calls)).toEqual([])
			expect(JSON.stringify(logged)).not.toMatch(/sigilosa|regras/)
		})
	})

	it('o sinal de vida da Anthropic conta como atividade', async () => {
		reply = async (answer) => {
			answer.open()
			for (let ping = 0; ping < 6; ping += 1) {
				await wait(TIMEOUT_MS / 3)
				answer.write({ type: 'ping' })
			}
			answer.text('Demorou')
			answer.close()
		}

		await expect(ask('anthropic').result).resolves.toMatchObject({ text: 'Demorou' })
	})

	it('silêncio antes do texto: a entrada já cobrada é registrada, sem nova tentativa', async () => {
		reply = (answer) => (answer.vendor === 'anthropic' ? answer.open() : answer.answer('reserva'))

		const { result, charged } = ask('anthropic,openai')

		await expect(result).resolves.toMatchObject({ vendor: 'openai', tokenCost: 10 })
		expect(calls).toEqual(['anthropic', 'openai'])
		expect(charged).toEqual([['anthropic', 7]])
	})

	it('sobrecarga avisada por evento, antes do texto, é tentada de novo', async () => {
		reply = (answer, call) => {
			if (call > 1) return answer.answer('Agora foi')
			answer.open()
			answer.write({ type: 'error', error: { type: 'overloaded_error', message: 'x' } })
			answer.response.end()
		}

		await expect(ask('anthropic').result).resolves.toMatchObject({ text: 'Agora foi', tokenCost: 17 })
		expect(calls).toHaveLength(2)
	})

	it('sem o evento de consumo, a OpenAI é cobrada pela estimativa', async () => {
		reply = (answer) => {
			answer.open()
			answer.text('12345678')
			answer.write({ choices: [{ delta: {}, finish_reason: 'stop' }] })
			answer.response.end()
		}

		await expect(ask('openai').result).resolves.toMatchObject({ tokenCost: 8 })
	})

	it('cancelamentos não fecham um circuito que estava prestes a abrir', async () => {
		reply = (answer, call) => (call === 5 ? answer.open() : answer.fail(401))

		for (let call = 0; call < 4; call += 1) await ask('anthropic').result.catch(() => undefined)
		const { result, client } = ask('anthropic')
		setTimeout(() => client.abort(), 50)
		await expect(result).rejects.toMatchObject({ failure: 'cancelled' })
		await ask('anthropic').result.catch(() => undefined)

		expect(anthropicCircuitBreaker.getState()).toBe('open')
	})
})
