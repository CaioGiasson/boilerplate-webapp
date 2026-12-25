import { TooManyRequestsError } from '@/errors'
import { extractClientIp, rateLimitIpKey } from '@/utils/clientIp'

/**
 * In-memory rate limiter for Node API routes (not next-intl edge middleware).
 *
 * Current deploy model: **single machine / single Node process** (see
 * `docs/architecture.md`). Process-local Map is acceptable; it resets on restart.
 *
 * If the architecture moves to multiple pods behind a load balancer, do **not**
 * rely on this alone — enforce rate limits at the **API gateway** (preferred) or
 * swap the store for a shared one. Tracked as ESC-01 in `docs/known-issues/scalability.md`.
 *
 * Sign-up, sign-in and password recovery can also require a CAPTCHA
 * (`captcha.middleware.ts`), off unless its keys are set.
 *
 * Defaults for auth/nickname routes: 5 requests / 60s per IP+identifier key.
 * Progressive lockout after consecutive limit hits: 60s, then 5min, then 15min.
 * Consecutive hits reset after 15min idle (no consumes for that key).
 */

export const AUTH_RATE_LIMIT_MAX = 5
export const AUTH_RATE_LIMIT_WINDOW_MS = 60_000
export const AUTH_RATE_LIMIT_LOCKOUTS_MS = [60_000, 5 * 60_000, 15 * 60_000] as const
export const AUTH_RATE_LIMIT_IDLE_RESET_MS = 15 * 60_000
export const AUTH_RATE_LIMIT_MESSAGE = 'Too many requests. Try again later.'

/** Image list (scope=all/mine): 120 req/min per IP (+ user when authenticated). */
export const IMAGE_LIST_RATE_LIMIT_MAX = 120
export const IMAGE_LIST_RATE_LIMIT_WINDOW_MS = 60_000

/** Image upload: 30 req/min per IP+user. */
export const IMAGE_UPLOAD_RATE_LIMIT_MAX = 30
export const IMAGE_UPLOAD_RATE_LIMIT_WINDOW_MS = 60_000

/** Remote import: 15 req/min per IP+user. */
export const IMAGE_IMPORT_RATE_LIMIT_MAX = 15
export const IMAGE_IMPORT_RATE_LIMIT_WINDOW_MS = 60_000

/** Segundo passo do 2FA: 5 tentativas/min **por conta** (independe do IP), com bloqueio progressivo. */
export const TWO_FACTOR_USER_RATE_LIMIT_MAX = 5
/** Por IP o teto é mais folgado (um escritório/NAT tem muitos usuários); quem segura a força bruta é o limite por conta. */
export const TWO_FACTOR_IP_RATE_LIMIT_MAX = 30

export type RateLimitRequest = {
	headers: {
		get(name: string): string | null
	}
}

export type RateLimiter = {
	consume(key: string): void
}

type Bucket = {
	count: number
	windowStart: number
	consecutiveLimitHits: number
	lockUntil: number
	lastSeen: number
}

export type InMemoryRateLimiterOptions = {
	max?: number
	windowMs?: number
	lockoutsMs?: readonly number[]
	idleResetMs?: number
	now?: () => number
}

export class InMemoryRateLimiter implements RateLimiter {
	private readonly store = new Map<string, Bucket>()
	private readonly max: number
	private readonly windowMs: number
	private readonly lockoutsMs: readonly number[]
	private readonly idleResetMs: number
	private readonly now: () => number

	constructor(options: InMemoryRateLimiterOptions = {}) {
		this.max = options.max ?? AUTH_RATE_LIMIT_MAX
		this.windowMs = options.windowMs ?? AUTH_RATE_LIMIT_WINDOW_MS
		this.lockoutsMs = options.lockoutsMs ?? AUTH_RATE_LIMIT_LOCKOUTS_MS
		this.idleResetMs = options.idleResetMs ?? AUTH_RATE_LIMIT_IDLE_RESET_MS
		this.now = options.now ?? Date.now
	}

	clear(): void {
		this.store.clear()
	}

	consume(key: string): void {
		const now = this.now()
		this.pruneIdle(now)
		const existing = this.store.get(key)
		const bucket = this.reviveOrCreate(key, existing, now)

		if (now < bucket.lockUntil) {
			bucket.lastSeen = now
			this.store.set(key, bucket)
			throw this.tooMany(bucket.lockUntil, now)
		}

		if (now - bucket.windowStart >= this.windowMs) {
			bucket.count = 0
			bucket.windowStart = now
		}

		bucket.count += 1
		bucket.lastSeen = now

		if (bucket.count > this.max) {
			bucket.consecutiveLimitHits += 1
			const lockMs = this.lockoutsMs[Math.min(bucket.consecutiveLimitHits - 1, this.lockoutsMs.length - 1)]
			bucket.lockUntil = now + lockMs
			this.store.set(key, bucket)
			throw this.tooMany(bucket.lockUntil, now)
		}

		this.store.set(key, bucket)
	}

	private pruneIdle(now: number): void {
		if (this.store.size < 2048) {
			return
		}
		for (const [key, bucket] of this.store) {
			if (now - bucket.lastSeen >= this.idleResetMs && now >= bucket.lockUntil) {
				this.store.delete(key)
			}
		}
	}

	private reviveOrCreate(key: string, existing: Bucket | undefined, now: number): Bucket {
		if (!existing || now - existing.lastSeen >= this.idleResetMs) {
			const fresh: Bucket = {
				count: 0,
				windowStart: now,
				consecutiveLimitHits: 0,
				lockUntil: 0,
				lastSeen: now,
			}
			this.store.set(key, fresh)
			return fresh
		}
		return existing
	}

	private tooMany(lockUntil: number, now: number): TooManyRequestsError {
		const retryAfterSeconds = Math.max(1, Math.ceil((lockUntil - now) / 1000))
		return new TooManyRequestsError(AUTH_RATE_LIMIT_MESSAGE, retryAfterSeconds)
	}
}

const defaultAuthRateLimiter = new InMemoryRateLimiter()
const imageListRateLimiter = new InMemoryRateLimiter({
	max: IMAGE_LIST_RATE_LIMIT_MAX,
	windowMs: IMAGE_LIST_RATE_LIMIT_WINDOW_MS,
	lockoutsMs: [IMAGE_LIST_RATE_LIMIT_WINDOW_MS],
})
const imageUploadRateLimiter = new InMemoryRateLimiter({
	max: IMAGE_UPLOAD_RATE_LIMIT_MAX,
	windowMs: IMAGE_UPLOAD_RATE_LIMIT_WINDOW_MS,
	lockoutsMs: [IMAGE_UPLOAD_RATE_LIMIT_WINDOW_MS],
})
const imageImportRateLimiter = new InMemoryRateLimiter({
	max: IMAGE_IMPORT_RATE_LIMIT_MAX,
	windowMs: IMAGE_IMPORT_RATE_LIMIT_WINDOW_MS,
	lockoutsMs: [IMAGE_IMPORT_RATE_LIMIT_WINDOW_MS],
})

/** Pedidos de IA por pessoa. A cota de tokens (`AI_USER_DAILY_TOKENS`) limita o custo; este, a rajada. */
export const AI_RATE_LIMIT_MAX = 10
const aiRateLimiter = new InMemoryRateLimiter({ max: AI_RATE_LIMIT_MAX, lockoutsMs: [AUTH_RATE_LIMIT_WINDOW_MS] })

/** Envio direto, por pessoa: cada arquivo gasta dois pedidos, o de autorização e o de confirmação. */
export const FILE_UPLOAD_RATE_LIMIT_MAX = 60
const fileUploadRateLimiter = new InMemoryRateLimiter({
	max: FILE_UPLOAD_RATE_LIMIT_MAX,
	lockoutsMs: [AUTH_RATE_LIMIT_WINDOW_MS],
})

/** Denúncias por pessoa. */
export const REPORT_RATE_LIMIT_MAX = 10
const reportRateLimiter = new InMemoryRateLimiter({
	max: REPORT_RATE_LIMIT_MAX,
	lockoutsMs: [AUTH_RATE_LIMIT_WINDOW_MS],
})

/** Abrir pagamento ou conferir uma compra: cada pedido consulta a Stripe. A volta do pagamento confere sozinha. */
export const BILLING_RATE_LIMIT_MAX = 30
const billingRateLimiter = new InMemoryRateLimiter({
	max: BILLING_RATE_LIMIT_MAX,
	lockoutsMs: [AUTH_RATE_LIMIT_WINDOW_MS],
})

const twoFactorUserRateLimiter = new InMemoryRateLimiter({ max: TWO_FACTOR_USER_RATE_LIMIT_MAX })
const twoFactorIpRateLimiter = new InMemoryRateLimiter({
	max: TWO_FACTOR_IP_RATE_LIMIT_MAX,
	lockoutsMs: [AUTH_RATE_LIMIT_WINDOW_MS],
})

/** Só com o captcha ligado: o limite do login é por identificador, e trocá-lo a cada pedido inundaria a Cloudflare. */
export const CAPTCHA_IP_RATE_LIMIT_MAX = 30
const captchaIpRateLimiter = new InMemoryRateLimiter({
	max: CAPTCHA_IP_RATE_LIMIT_MAX,
	lockoutsMs: [AUTH_RATE_LIMIT_WINDOW_MS],
})

export function resetAuthRateLimitStoreForTests(): void {
	captchaIpRateLimiter.clear()
	aiRateLimiter.clear()
	reportRateLimiter.clear()
	billingRateLimiter.clear()
	fileUploadRateLimiter.clear()
	twoFactorUserRateLimiter.clear()
	twoFactorIpRateLimiter.clear()
	defaultAuthRateLimiter.clear()
	imageListRateLimiter.clear()
	imageUploadRateLimiter.clear()
	imageImportRateLimiter.clear()
}

export function normalizeRateLimitKeyPart(value: string): string {
	return value.trim().toLowerCase()
}

export function rateLimitKeyPartFromBody(body: unknown, fields: string[]): string {
	if (!body || typeof body !== 'object') {
		return ''
	}
	const record = body as Record<string, unknown>
	return fields.map((field) => (typeof record[field] === 'string' ? record[field] : '')).join('|')
}

export function assertRateLimit(
	request: RateLimitRequest,
	routeKey: string,
	suffix: string,
	limiter: RateLimiter
): void {
	const ip = rateLimitIpKey(extractClientIp(request))
	const route = normalizeRateLimitKeyPart(routeKey)
	const keySuffix = normalizeRateLimitKeyPart(suffix)
	limiter.consume(`${ip}:${route}:${keySuffix}`)
}

/**
 * O limite por IP do `/auth/2fa/verify` não segura quem já tem a senha e espalha as tentativas por muitos IPs: este
 * conta por conta (`userId` do desafio), então os 6 dígitos não são adivinháveis mesmo com botnet.
 */
export function assertTwoFactorIpRateLimit(request: RateLimitRequest): void {
	assertRateLimit(request, 'two-factor-verify', '', twoFactorIpRateLimiter)
}

export function assertCaptchaIpRateLimit(request: RateLimitRequest): void {
	assertRateLimit(request, 'captcha', '', captchaIpRateLimiter)
}

export function assertTwoFactorUserRateLimit(userId: string): void {
	twoFactorUserRateLimiter.consume(userId)
}

export function assertAiRateLimit(userId: string): void {
	aiRateLimiter.consume(userId)
}

export function assertReportRateLimit(userId: string): void {
	reportRateLimiter.consume(userId)
}

export function assertBillingRateLimit(userId: string): void {
	billingRateLimiter.consume(userId)
}

export function assertFileUploadRateLimit(userId: string): void {
	fileUploadRateLimiter.consume(userId)
}

export function assertAuthRateLimit(
	request: RateLimitRequest,
	keySuffix: string,
	limiter: RateLimiter = defaultAuthRateLimiter
): void {
	assertRateLimit(request, 'auth', keySuffix, limiter)
}

export function assertImageListRateLimit(request: RateLimitRequest, userId?: string): void {
	assertRateLimit(request, 'image-list', userId?.trim() || 'anon', imageListRateLimiter)
}

export function assertImageUploadRateLimit(request: RateLimitRequest, userId: string): void {
	assertRateLimit(request, 'image-upload', userId, imageUploadRateLimiter)
}

export function assertImageImportRateLimit(request: RateLimitRequest, userId: string): void {
	assertRateLimit(request, 'image-import', userId, imageImportRateLimiter)
}
