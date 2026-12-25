import LogManager from '@/managers/Log.manager'
import TurnstileService from '@/services/Captcha/Turnstile.service'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

jest.mock('@/utils/retryWithJitter', () => {
	const actual = jest.requireActual('@/utils/retryWithJitter')
	return {
		...actual,
		retryWithJitter: (fn: () => Promise<unknown>, options: object) =>
			actual.retryWithJitter(fn, { ...options, sleep: async () => undefined }),
	}
})

const config = {
	siteKey: 'site',
	secretKey: 'segredo',
	verifyUrl: 'https://verify.example/siteverify',
	acceptTestingKeys: true,
}
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function serviceWith(...answers: Array<Response | Error>) {
	const fetchImpl = jest.fn(async (_url: string, _init: RequestInit) => {
		const next = answers.shift()
		if (next instanceof Error) throw next
		return next as Response
	})
	const bodies = () => fetchImpl.mock.calls.map(([, init]) => Object.fromEntries(init.body as URLSearchParams))
	return { service: new TurnstileService(config, fetchImpl as unknown as typeof fetch), fetchImpl, bodies }
}

describe('TurnstileService', () => {
	beforeEach(() => {
		resetExternalBreakersForTests()
		for (const level of ['info', 'warn', 'error'] as const) jest.spyOn(LogManager, level).mockImplementation()
	})
	afterEach(() => jest.restoreAllMocks())

	it('sem chaves fica desligado', () => {
		expect(new TurnstileService(null).isEnabled()).toBe(false)
	})

	it('aceita o token do próprio formulário', async () => {
		const { service, bodies } = serviceWith(answer({ success: true, action: 'login' }))
		expect(await service.verify('token', 'login')).toBe(true)
		expect(bodies()).toEqual([
			{ secret: 'segredo', response: 'token', idempotency_key: expect.stringMatching(/^[0-9a-f-]{36}$/) },
		])
	})

	it('recusa token de outro formulário, mas aceita as chaves de teste da Cloudflare', async () => {
		const { service } = serviceWith(
			answer({ success: true, action: 'register' }),
			answer({ success: true }),
			answer({ success: true, metadata: { result_with_testing_key: true } })
		)
		expect(await service.verify('token', 'login')).toBe(false)
		expect(await service.verify('token', 'login')).toBe(false)
		expect(await service.verify('token', 'login')).toBe(true)
	})

	it('repete uma vez, com a mesma chave de idempotência, quando a Cloudflare falha', async () => {
		const { service, bodies } = serviceWith(new TypeError('rede'), answer({ success: true, action: 'login' }))
		expect(await service.verify('token', 'login')).toBe(true)
		const [first, second] = bodies()
		expect(second.idempotency_key).toBe(first.idempotency_key)
	})

	it.each([
		['chave errada', () => answer({ success: false, 'error-codes': ['invalid-input-secret'] }, 400)],
		['erro interno', () => answer({ success: false, 'error-codes': ['internal-error'] })],
		['página de erro', () => new Response('<html>', { status: 502 })],
	])('lança com %s: o visitante não tem culpa', async (_label, build) => {
		const { service, fetchImpl } = serviceWith(build(), build())
		await expect(service.verify('token', 'login')).rejects.toThrow('Turnstile answered')
		expect(fetchImpl).toHaveBeenCalledTimes(2)
	})

	it('chave errada aparece no log, sem ser escondida', async () => {
		jest.mocked(LogManager.error).mockRestore()
		const output = jest.spyOn(process.stderr, 'write').mockReturnValue(true)
		const build = () => answer({ success: false, 'error-codes': ['invalid-input-secret'] }, 400)
		const { service } = serviceWith(build(), build())
		LogManager.error('Captcha', await service.verify('token', 'login').catch((error: unknown) => error))
		expect(output.mock.calls.flat().join(' ')).toContain('Turnstile answered 400: server key rejected')
	})

	it('chave de teste não vale em produção', async () => {
		const testing = answer({ success: true, metadata: { result_with_testing_key: true } })
		const service = new TurnstileService({ ...config, acceptTestingKeys: false }, async () => testing)
		await expect(service.verify('token', 'login')).rejects.toThrow('testing keys')
	})

	it('tokens ruins em série não derrubam a verificação dos outros', async () => {
		const bad = Array.from({ length: 5 }, () => answer({ success: false, 'error-codes': ['bad-request'] }, 400))
		const html = Array.from({ length: 5 }, () => new Response('<html>', { status: 403 }))
		const { service } = serviceWith(...bad, ...html, answer({ success: true, action: 'login' }))
		for (let attempt = 0; attempt < 10; attempt += 1) expect(await service.verify('lixo', 'login')).toBe(false)
		expect(await service.verify('token', 'login')).toBe(true)
	})
})
