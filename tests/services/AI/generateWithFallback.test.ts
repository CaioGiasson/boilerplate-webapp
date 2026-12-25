import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { getAiConfig } from '@/config/env'
import LogManager from '@/managers/Log.manager'
import { createVendors } from '@/services/AI/AI.service'
import { generateWithFallback } from '@/services/AI/generateWithFallback'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

const REQUEST = { operation: 'summarize', instructions: 'regras', input: 'conversa sigilosa' } as const
const ANSWER = 'resposta sigilosa'

/** Os SDKs de verdade contra um servidor local que faz o papel dos dois fornecedores. */
describe('generateWithFallback', () => {
	let server: Server
	let calls: string[]
	let anthropicStatus: number | 'silent'
	let logged: unknown[][]
	const originalEnv = process.env

	beforeEach(async () => {
		resetExternalBreakersForTests()
		calls = []
		anthropicStatus = 200
		server = createServer((request, response) => {
			const vendor = request.url!.startsWith('/anthropic') ? 'anthropic' : 'openai'
			calls.push(vendor)
			if (vendor === 'anthropic' && anthropicStatus === 'silent') return
			const status = vendor === 'anthropic' ? (anthropicStatus as number) : 200
			const success =
				vendor === 'anthropic'
					? {
							content: [{ type: 'text', text: ANSWER }],
							stop_reason: 'end_turn',
							usage: { input_tokens: 2, output_tokens: 1 },
						}
					: { choices: [{ message: { content: ANSWER } }], usage: { total_tokens: 4 } }
			response.writeHead(status, { 'content-type': 'application/json' })
			response.end(JSON.stringify(status === 200 ? success : { error: { message: REQUEST.input } }))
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

	it.each([429, 500, 529, 401, 'silent' as const])('primeiro com falha %p: o segundo responde', async (status) => {
		anthropicStatus = status

		await expect(generateWithFallback(vendors('anthropic,openai'), REQUEST)).resolves.toMatchObject({
			text: ANSWER,
			vendor: 'openai',
		})
		expect(calls.at(-1)).toBe('openai')
		expect(logged).toEqual([
			['AI call failed', expect.objectContaining({ vendor: 'anthropic', fallbackTo: 'openai' })],
			[
				'AI call completed',
				{
					operation: 'summarize',
					vendor: 'openai',
					model: 'gpt-5.4-mini',
					tokenCost: 4,
					latencyMs: expect.any(Number),
				},
			],
		])
	})

	it('pedido inválido (400) não gasta o segundo fornecedor', async () => {
		anthropicStatus = 400

		await expect(generateWithFallback(vendors('anthropic,openai'), REQUEST)).rejects.toMatchObject({ status: 400 })
		expect(calls).toEqual(['anthropic'])
	})

	it('a conversa não vai para o log, na falha nem no sucesso', async () => {
		anthropicStatus = 500

		await generateWithFallback(vendors('anthropic,openai'), REQUEST)

		expect(logged).toHaveLength(2)
		expect(JSON.stringify(logged)).not.toMatch(/sigilosa|regras/)
	})
})
