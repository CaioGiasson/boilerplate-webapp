import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getAiConfig } from '@/config/env'
import LogManager from '@/managers/Log.manager'
import { createVendors } from '@/services/AI/AI.service'
import { generateWithFallback } from '@/services/AI/generateWithFallback'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

const REQUEST = { operation: 'summarize', instructions: 'regras', input: 'conversa sigilosa' } as const
const ANSWER = 'resposta sigilosa'

const DEFECTS = {
	silent: () => undefined,
	'corpo parado': (response: ServerResponse) => {
		response.writeHead(200, { 'content-type': 'application/json' })
		response.write('{"')
	},
	'corpo cortado': (response: ServerResponse) => {
		response.writeHead(200, { 'content-type': 'application/json', 'content-length': '500' })
		response.write('{"', () => response.destroy())
	},
	'JSON inválido': (response: ServerResponse) => {
		response.writeHead(200, { 'content-type': 'application/json' })
		response.end(ANSWER)
	},
	'página HTML': (response: ServerResponse) => {
		response.writeHead(200, { 'content-type': 'text/html' })
		response.end(`<p>${ANSWER}</p>`)
	},
}
type Defect = keyof typeof DEFECTS

/** Os SDKs de verdade contra um servidor local que faz o papel dos dois fornecedores. */
describe('generateWithFallback', () => {
	let server: Server
	let calls: string[]
	/** Status HTTP do primeiro fornecedor, ou um defeito na resposta dele. */
	let firstVendor: number | Defect
	let logged: unknown[][]
	const originalEnv = process.env

	beforeEach(async () => {
		resetExternalBreakersForTests()
		calls = []
		firstVendor = 200
		server = createServer((request, response) => {
			const vendor = request.url!.startsWith('/anthropic') ? 'anthropic' : 'openai'
			const outcome = calls.length === 0 || calls.at(-1) === vendor ? firstVendor : 200
			calls.push(vendor)
			if (typeof outcome === 'string') return DEFECTS[outcome](response)
			const success =
				vendor === 'anthropic'
					? {
							content: [{ type: 'text', text: ANSWER }],
							stop_reason: 'end_turn',
							usage: { input_tokens: 2, output_tokens: 1 },
						}
					: { choices: [{ message: { content: ANSWER } }], usage: { total_tokens: 4 } }
			response.writeHead(outcome, { 'content-type': 'application/json' })
			response.end(JSON.stringify(outcome === 200 ? success : { error: { message: REQUEST.input } }))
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

	const vendors = (provider: string) =>
		createVendors(
			getAiConfig({ AI_PROVIDER: provider, ANTHROPIC_API_KEY: 'a', OPENAI_API_KEY: 'b', AI_TIMEOUT_MS: '300' })
		)

	it.each([
		['openai', 4],
		['anthropic', 3],
	])('funciona só com %s', async (provider, tokenCost) => {
		await expect(generateWithFallback(vendors(provider), REQUEST)).resolves.toMatchObject({
			text: ANSWER,
			vendor: provider,
			tokenCost,
		})
		expect(calls).toEqual([provider])
	})

	it('com os dois, só chama o primeiro quando ele responde', async () => {
		await generateWithFallback(vendors('anthropic,openai'), REQUEST)

		expect(calls).toEqual(['anthropic'])
	})

	const failures = [429, 500, 529, 401, ...(Object.keys(DEFECTS) as Defect[])]
	const orders = [
		['anthropic', 'openai'],
		['openai', 'anthropic'],
	]
	it.each(orders.flatMap(([first, second]) => failures.map((failure) => [first, failure, second] as const)))(
		'%s com falha %p: %s responde no prazo',
		async (first, failure, second) => {
			firstVendor = failure
			const startedAt = Date.now()

			await expect(generateWithFallback(vendors(`${first},${second}`), REQUEST)).resolves.toMatchObject({
				text: ANSWER,
				vendor: second,
			})
			expect(Date.now() - startedAt).toBeLessThan(900)
			expect(calls.at(-1)).toBe(second)
			expect(logged).toEqual([
				[
					'AI call failed',
					expect.objectContaining({ vendor: first, model: expect.any(String), fallbackTo: second }),
				],
				[
					'AI call completed',
					expect.objectContaining({ operation: 'summarize', vendor: second, truncated: false }),
				],
			])
			expect(JSON.stringify(logged)).not.toMatch(/sigilosa|regras/)
		}
	)

	it.each(['anthropic', 'openai'])('o erro final de %s não cita a resposta', async (vendor) => {
		firstVendor = 'JSON inválido'

		const error = await generateWithFallback(vendors(vendor), REQUEST).catch((reason: Error) => reason)

		expect(error).toMatchObject({ message: `AI provider ${vendor} failed: unavailable`, cause: undefined })
	})

	it('pedido inválido (400) não gasta o segundo fornecedor', async () => {
		firstVendor = 400

		await expect(generateWithFallback(vendors('anthropic,openai'), REQUEST)).rejects.toMatchObject({ status: 400 })
		expect(calls).toEqual(['anthropic'])
	})

	it('nada da conversa vai para o log', async () => {
		firstVendor = 400

		await generateWithFallback(vendors('openai'), REQUEST).catch(() => undefined)

		expect(logged).toHaveLength(1)
		expect(JSON.stringify(logged)).not.toMatch(/sigilosa|regras/)
	})

	it('em modo de depuração do SDK, a conversa não vai para o console', async () => {
		process.env.OPENAI_LOG = 'debug'
		process.env.ANTHROPIC_LOG = 'debug'
		const debug = jest.spyOn(console, 'debug').mockImplementation()
		const info = jest.spyOn(console, 'info').mockImplementation()

		await generateWithFallback(vendors('openai'), REQUEST)
		await generateWithFallback(vendors('anthropic'), REQUEST)

		expect([...debug.mock.calls, ...info.mock.calls]).toEqual([])
	})
})
