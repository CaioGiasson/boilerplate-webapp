import LogManager from '@/managers/Log.manager'
import { CAPTCHA_IP_RATE_LIMIT_MAX, resetAuthRateLimitStoreForTests } from '@/middleware/rateLimit.middleware'
import { assertCaptcha } from '@/middleware/captcha.middleware'

const captcha = (verify: jest.Mock, enabled = true) => ({ isEnabled: () => enabled, verify })

const request = { headers: { get: (name: string) => (name === 'x-forwarded-for' ? '203.0.113.1' : null) } }

describe('assertCaptcha', () => {
	beforeEach(() => resetAuthRateLimitStoreForTests())

	it('desligado, não confere nada', async () => {
		const verify = jest.fn()
		await expect(assertCaptcha(request, captcha(verify, false), {}, 'login')).resolves.toBeUndefined()
		expect(verify).not.toHaveBeenCalled()
	})

	it.each([null, {}, { captchaToken: ' ' }, { captchaToken: 1 }, { captchaToken: 'x'.repeat(2049) }])(
		'recusa sem perguntar à Cloudflare quando o corpo não traz um token possível (%#)',
		async (body) => {
			const verify = jest.fn()
			await expect(assertCaptcha(request, captcha(verify), body, 'login')).rejects.toMatchObject({
				code: 'CAPTCHA_FAILED',
				statusCode: 400,
			})
			expect(verify).not.toHaveBeenCalled()
		}
	)

	it('aceita ou recusa conforme a resposta', async () => {
		const verify = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
		await expect(
			assertCaptcha(request, captcha(verify), { captchaToken: 't' }, 'register')
		).resolves.toBeUndefined()
		expect(verify).toHaveBeenCalledWith('t', 'register')
		await expect(assertCaptcha(request, captcha(verify), { captchaToken: 't' }, 'register')).rejects.toMatchObject({
			code: 'CAPTCHA_FAILED',
		})
	})

	it('sem resposta da Cloudflare, fecha com 503', async () => {
		jest.spyOn(LogManager, 'error').mockImplementation()
		const verify = jest.fn().mockRejectedValue(new Error('fora do ar'))
		await expect(assertCaptcha(request, captcha(verify), { captchaToken: 't' }, 'login')).rejects.toMatchObject({
			statusCode: 503,
		})
	})

	it('um IP só não inunda a Cloudflare', async () => {
		const verify = jest.fn().mockResolvedValue(true)
		const check = () => assertCaptcha(request, captcha(verify), { captchaToken: 't' }, 'login')
		for (let i = 0; i < CAPTCHA_IP_RATE_LIMIT_MAX; i += 1) await check()
		await expect(check()).rejects.toMatchObject({ statusCode: 429 })
		expect(verify).toHaveBeenCalledTimes(CAPTCHA_IP_RATE_LIMIT_MAX)
	})
})
