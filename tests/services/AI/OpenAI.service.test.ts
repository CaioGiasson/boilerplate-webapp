import OpenAIService from '@/services/AI/vendors/OpenAI.service'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

import { vendorConfig } from '../../helpers/aiVendorConfig'

const REQUEST = { operation: 'summarize', instructions: 'regras', input: 'oi' } as const

function completion(content: string | null, totalTokens = 11) {
	return { choices: [{ message: { content } }], usage: { total_tokens: totalTokens } }
}

function build(create: jest.Mock) {
	const client = { chat: { completions: { create } } }
	return new OpenAIService(vendorConfig('openai', { summarize: 'modelo-do-resumo' }), client as never)
}

describe('OpenAIService.generateText', () => {
	beforeEach(() => {
		resetExternalBreakersForTests()
	})

	it('manda as regras como sistema, usa o modelo da função e soma os tokens', async () => {
		const create = jest.fn(async () => completion('  olá  '))

		const result = await build(create).generateText(REQUEST)

		expect(create).toHaveBeenCalledWith(
			{
				model: 'modelo-do-resumo',
				messages: [
					{ role: 'system', content: 'regras' },
					{ role: 'user', content: 'oi' },
				],
			},
			{ signal: expect.any(AbortSignal) }
		)
		expect(result).toEqual({
			text: 'olá',
			vendor: 'openai',
			model: 'modelo-do-resumo',
			tokenCost: 11,
			truncated: false,
		})
	})

	it('recusa do modelo não passa ao próximo fornecedor', async () => {
		const create = jest.fn(async () => ({ choices: [{ message: { content: null, refusal: 'não posso' } }] }))

		await expect(build(create).generateText(REQUEST)).rejects.toMatchObject({
			failure: 'refused',
			canFallback: false,
		})
	})

	it('resposta vazia passa ao próximo fornecedor', async () => {
		const create = jest.fn(async () => completion('   '))

		await expect(build(create).generateText(REQUEST)).rejects.toMatchObject({ failure: 'empty', canFallback: true })
	})

	it('retenta uma vez em erro 429 e devolve o resultado da segunda tentativa', async () => {
		const create = jest
			.fn()
			.mockRejectedValueOnce(Object.assign(new Error('rate limit'), { status: 429 }))
			.mockResolvedValueOnce(completion('depois'))

		await expect(build(create).generateText(REQUEST)).resolves.toMatchObject({ text: 'depois' })
		expect(create).toHaveBeenCalledTimes(2)
	})

	it('não retenta nem passa adiante um pedido inválido (400)', async () => {
		const create = jest.fn().mockRejectedValue(Object.assign(new Error('bad request'), { status: 400 }))

		await expect(build(create).generateText(REQUEST)).rejects.toMatchObject({ status: 400, canFallback: false })
		expect(create).toHaveBeenCalledTimes(1)
	})
})
