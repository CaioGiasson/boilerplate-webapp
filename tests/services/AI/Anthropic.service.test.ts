import Anthropic from '@anthropic-ai/sdk'
import AnthropicService from '@/services/AI/vendors/Anthropic.service'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'
import { vendorConfig } from '../../helpers/aiVendorConfig'

const REQUEST = { operation: 'summarize', instructions: 'regras', input: 'oi' } as const

function message(overrides: object = {}) {
	return {
		content: [
			{ type: 'thinking', thinking: '', signature: 's' },
			{ type: 'text', text: '  olá  ' },
		],
		stop_reason: 'end_turn',
		usage: { input_tokens: 5, output_tokens: 3, cache_creation_input_tokens: 2, cache_read_input_tokens: null },
		...overrides,
	}
}

function build(create: jest.Mock) {
	return new AnthropicService(vendorConfig('anthropic', { summarize: 'modelo-do-resumo' }), {
		messages: { create },
	} as never)
}

describe('AnthropicService.generateText', () => {
	beforeEach(() => {
		resetExternalBreakersForTests()
	})

	it('manda as regras em system, ignora o bloco de raciocínio e soma os tokens', async () => {
		const create = jest.fn(async () => message())

		const result = await build(create).generateText(REQUEST)

		expect(create).toHaveBeenCalledWith(
			{
				model: 'modelo-do-resumo',
				max_tokens: 16_000,
				output_config: { effort: 'low' },
				system: [{ type: 'text', text: 'regras', cache_control: { type: 'ephemeral' } }],
				messages: [{ role: 'user', content: 'oi' }],
			},
			{ signal: expect.any(AbortSignal) }
		)
		expect(result).toEqual({
			text: 'olá',
			vendor: 'anthropic',
			model: 'modelo-do-resumo',
			tokenCost: 10,
			truncated: false,
		})
	})

	it('sem instruções, não manda system', async () => {
		const create = jest.fn().mockResolvedValue(message())

		await build(create).generateText({ operation: 'generateText', input: 'oi' })

		expect(create.mock.calls[0][0]).not.toHaveProperty('system')
	})

	it('recusa do modelo não passa ao próximo fornecedor', async () => {
		const create = jest.fn(async () => message({ stop_reason: 'refusal', content: [] }))

		await expect(build(create).generateText(REQUEST)).rejects.toMatchObject({
			failure: 'refused',
			canFallback: false,
		})
	})

	it('avisa quando o texto foi cortado no teto de saída', async () => {
		const create = jest.fn(async () => message({ stop_reason: 'max_tokens' }))

		await expect(build(create).generateText(REQUEST)).resolves.toMatchObject({ text: 'olá', truncated: true })
	})

	it('pedidos inválidos não abrem o circuito para as outras pessoas', async () => {
		const create = jest.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 400 }))
		const service = build(create)

		for (let call = 0; call < 6; call += 1) {
			await expect(service.generateText(REQUEST)).rejects.toMatchObject({ failure: 'rejected' })
		}
		expect(create).toHaveBeenCalledTimes(6)
	})

	it('resposta sem texto passa ao próximo fornecedor', async () => {
		const create = jest.fn(async () => message({ content: [], stop_reason: 'max_tokens' }))

		await expect(build(create).generateText(REQUEST)).rejects.toMatchObject({ failure: 'empty', canFallback: true })
	})

	it.each([
		['prazo estourado', new Anthropic.APIConnectionTimeoutError(), 2],
		['429', Object.assign(new Error('x'), { status: 429 }), 2],
		['529', Object.assign(new Error('x'), { status: 529 }), 2],
		['chave inválida (401)', Object.assign(new Error('x'), { status: 401 }), 1],
	])('%s passa ao próximo fornecedor', async (_name, error, attempts) => {
		const create = jest.fn().mockRejectedValue(error)

		await expect(build(create).generateText(REQUEST)).rejects.toMatchObject({ canFallback: true })
		expect(create).toHaveBeenCalledTimes(attempts)
	})

	it('o erro não carrega a mensagem do fornecedor, que pode repetir o prompt', async () => {
		const create = jest.fn().mockRejectedValue(Object.assign(new Error('prompt secreto'), { status: 400 }))

		const error = await build(create)
			.generateText(REQUEST)
			.catch((reason: Error) => reason)

		expect(error).toMatchObject({ message: 'AI provider anthropic failed: rejected (HTTP 400)', cause: undefined })
	})
})
