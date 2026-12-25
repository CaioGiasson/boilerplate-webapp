import { ServiceUnavailableError, ValidationError } from '@/errors'
import { assertCaptchaIpRateLimit, type RateLimitRequest } from '@/middleware/rateLimit.middleware'
import LogManager from '@/managers/Log.manager'
import type { CaptchaAction, CaptchaPort } from '@/services/Captcha/captcha.port'

/** Limite do próprio Turnstile. */
const TOKEN_MAX_LENGTH = 2048

function readToken(body: unknown): string {
	const token = (body as { captchaToken?: unknown } | null)?.captchaToken
	return typeof token === 'string' && token.length <= TOKEN_MAX_LENGTH ? token.trim() : ''
}

/**
 * Recusa o pedido sem `captchaToken` válido no corpo; sem chaves configuradas, não faz nada. Chame depois do limite de
 * tentativas e da validação do corpo: cada token só vale uma vez. Sem resposta da Cloudflare recusa com 503, para que
 * derrubar a verificação não seja um jeito de passar por ela.
 */
export async function assertCaptcha(
	request: RateLimitRequest,
	captcha: CaptchaPort,
	body: unknown,
	action: CaptchaAction
): Promise<void> {
	if (!captcha.isEnabled()) return

	const token = readToken(body)
	let accepted = false
	if (token) {
		assertCaptchaIpRateLimit(request)
		try {
			accepted = await captcha.verify(token, action)
		} catch (error: unknown) {
			LogManager.error('Captcha verification failed', error)
			throw new ServiceUnavailableError('Captcha verification is unavailable. Try again.')
		}
	}
	if (!accepted) {
		throw new ValidationError('Captcha missing or invalid', 'CAPTCHA_FAILED')
	}
}
