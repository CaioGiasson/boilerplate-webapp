import LogManager from '@/managers/Log.manager'
import { assertCaptcha } from '@/middleware/captcha.middleware'

const captcha = (verify: jest.Mock, enabled = true) => ({ isEnabled: () => enabled, verify })

describe('assertCaptcha', () => {
	it('desligado, não confere nada', async () => {
		const verify = jest.fn()
		await expect(assertCaptcha(captcha(verify, false), {}, 'login')).resolves.toBeUndefined()
		expect(verify).not.toHaveBeenCalled()
	})

	it.each([null, {}, { captchaToken: ' ' }, { captchaToken: 1 }, { captchaToken: 'x'.repeat(2049) }])(
		'recusa sem perguntar à Cloudflare quando o corpo não traz um token possível (%#)',
		async (body) => {
			const verify = jest.fn()
			await expect(assertCaptcha(captcha(verify), body, 'login')).rejects.toMatchObject({
				code: 'CAPTCHA_FAILED',
				statusCode: 400,
			})
			expect(verify).not.toHaveBeenCalled()
		}
	)

	it('aceita ou recusa conforme a resposta', async () => {
		const verify = jest.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
		await expect(assertCaptcha(captcha(verify), { captchaToken: 't' }, 'register')).resolves.toBeUndefined()
		expect(verify).toHaveBeenCalledWith('t', 'register')
		await expect(assertCaptcha(captcha(verify), { captchaToken: 't' }, 'register')).rejects.toMatchObject({
			code: 'CAPTCHA_FAILED',
		})
	})

	it('sem resposta da Cloudflare, fecha com 503', async () => {
		jest.spyOn(LogManager, 'error').mockImplementation()
		const verify = jest.fn().mockRejectedValue(new Error('fora do ar'))
		await expect(assertCaptcha(captcha(verify), { captchaToken: 't' }, 'login')).rejects.toMatchObject({
			statusCode: 503,
		})
	})
})
