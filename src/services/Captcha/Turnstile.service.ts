import { randomUUID } from 'node:crypto'
import { getTurnstileConfig, type TurnstileConfig } from '@/config/env'
import { IntegrationError } from '@/errors'
import LogManager from '@/managers/Log.manager'
import type { CaptchaAction, CaptchaPort } from '@/services/Captcha/captcha.port'
import { turnstileCircuitBreaker } from '@/services/resilience/externalBreakers'
import { retryWithJitter } from '@/utils/retryWithJitter'

const TIMEOUT_MS = 5_000
const MAX_ATTEMPTS = 2

/** O visitante não tem culpa destes: a chave do servidor está errada ou a Cloudflare falhou. */
const SERVICE_ERRORS: Record<string, string> = {
	// Sem a palavra que o log esconde (`Log.manager.ts`).
	'missing-input-secret': 'server key rejected',
	'invalid-input-secret': 'server key rejected',
	'internal-error': 'internal error',
}

type SiteverifyResponse = {
	success?: boolean
	action?: string
	'error-codes'?: string[]
	metadata?: { result_with_testing_key?: boolean }
}

/** Cloudflare Turnstile. Guia: docs/operators/captcha.md. */
export default class TurnstileService implements CaptchaPort {
	constructor(
		private readonly config: TurnstileConfig | null = getTurnstileConfig(),
		private readonly fetchImpl: typeof fetch = fetch
	) {}

	isEnabled(): boolean {
		return this.config !== null
	}

	async verify(token: string, action: CaptchaAction): Promise<boolean> {
		const { config } = this
		if (!config) throw new IntegrationError('Turnstile is not configured')

		// O token só pode ser conferido uma vez; com a mesma chave, repetir a chamada devolve a primeira resposta.
		const idempotencyKey = randomUUID()
		const result = await turnstileCircuitBreaker.execute(() =>
			retryWithJitter(() => this.siteverify(config, token, idempotencyKey), {
				maxAttempts: MAX_ATTEMPTS,
				shouldRetry: () => true,
			})
		)

		if (!result.success) {
			LogManager.info('Turnstile rejected a token', { action, errorCodes: result['error-codes'] ?? [] })
			return false
		}
		const testing = result.metadata?.result_with_testing_key === true
		if (testing && !config.acceptTestingKeys) {
			throw new IntegrationError('Turnstile testing keys do not protect production')
		}
		// As chaves de teste da Cloudflare não devolvem a ação do formulário.
		if (result.action !== action && !testing) {
			LogManager.warn('Turnstile token came from another form', { action, tokenAction: result.action })
			return false
		}
		return true
	}

	private async siteverify(
		config: TurnstileConfig,
		token: string,
		idempotencyKey: string
	): Promise<SiteverifyResponse> {
		const response = await this.fetchImpl(config.verifyUrl, {
			method: 'POST',
			body: new URLSearchParams({ secret: config.secretKey, response: token, idempotency_key: idempotencyKey }),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		})
		// Chave recusada vem com status 4xx e o motivo no corpo.
		const result = (await response.json().catch(() => null)) as SiteverifyResponse | null
		const errorCodes = result?.['error-codes'] ?? []
		const serviceErrors = errorCodes.flatMap((code) => SERVICE_ERRORS[code] ?? [])
		const refused = response.status >= 400 && response.status < 500 && response.status !== 429
		if (refused && serviceErrors.length === 0) {
			// Token malformado. Como falha do serviço, abriria o circuito e barraria o login de todo mundo.
			if (errorCodes.length === 0)
				LogManager.warn('Turnstile gave no reason for a refusal', { status: response.status })
			return { success: false, 'error-codes': [...errorCodes, `http-${response.status}`] }
		}
		if (typeof result?.success !== 'boolean' || serviceErrors.length > 0) {
			throw new IntegrationError(`Turnstile answered ${[response.status, ...serviceErrors].join(': ')}`)
		}
		return result
	}
}

let sharedCaptchaService: CaptchaPort | undefined

export function getCaptchaService(): CaptchaPort {
	sharedCaptchaService ??= new TurnstileService()
	return sharedCaptchaService
}
