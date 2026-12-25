import { AI_OPERATIONS, type AiOperation } from '@/constants/ai'
import { defaultStoragePublicBaseUrl } from '@/config/storageEndpoint.cjs'
import { TWO_FACTOR_KEY_ERROR, parseTwoFactorKey } from '@/utils/twoFactorCrypto'

const REQUIRED_ENV_VARS = [
	'DATABASE_URL',
	'CACHE_LIFETIME_SECONDS',
	'JWT_SECRET',
	'SPACES_ENDPOINT',
	'SPACES_BUCKET',
	'SPACES_ACCESS_KEY_ID',
	'SPACES_SECRET_ACCESS_KEY',
	'ENVIRONMENT',
] as const

/** Placeholder from `.env.example` — never a valid runtime secret. */
export const EXAMPLE_JWT_SECRET = 'change-me-in-production-use-a-long-random-string'

/** Placeholder Mongo password from `.env.example`. */
export const EXAMPLE_MONGO_ROOT_PASSWORD = 'change-me-generate-with-openssl-rand-base64-24'

/** Requires user:password@ in mongodb:// or mongodb+srv:// URLs. */
const DATABASE_URL_WITH_CREDENTIALS = /^mongodb(\+srv)?:\/\/[^/@\s]+:[^/@\s]+@/

function passwordFromDatabaseUrl(url: string): string | null {
	const match = url.match(/^mongodb(\+srv)?:\/\/[^/@\s]+:([^/@\s]+)@/)
	if (!match?.[2]) {
		return null
	}

	try {
		return decodeURIComponent(match[2])
	} catch {
		return match[2]
	}
}

function isProductionEnvironment(environment: string): boolean {
	const env = environment.trim().toLowerCase()
	return env === 'prod' || env === 'production'
}

const MIN_JWT_SECRET_LENGTH = 32
const DEFAULT_JWT_ISSUER = 'boilerplate-webapp'
const DEFAULT_JWT_AUDIENCE = 'boilerplate-webapp-web'

export type StorageConfig = {
	spacesEndpoint: string
	spacesBucket: string
	spacesAccessKeyId: string
	spacesSecretAccessKey: string
	spacesPublicBaseUrl: string
	environment: string
}

export type EmailProviderName = 'brevo' | 'none' | 'disabled'

export type EmailConfig = {
	provider: EmailProviderName
	from: string
	fromName?: string
	timeoutMs: number
	brevoApiKey: string
	brevoApiBaseUrl: string
	brevoSandbox: boolean
}

/** Config passed into BrevoService (subset of EmailConfig). */
export type BrevoEmailConfig = {
	apiKey: string
	apiBaseUrl: string
	from: string
	fromName?: string
	timeoutMs: number
	sandbox: boolean
}

const DEFAULT_BREVO_API_BASE_URL = 'https://api.brevo.com'
const DEFAULT_EMAIL_TIMEOUT_MS = 10_000
const DEFAULT_APP_BASE_URL = 'http://localhost:3000'
const EMAIL_PROVIDERS = new Set<string>(['brevo', 'none', 'disabled'])

/**
 * Rejects empty, example, or short JWT secrets. Does not log the value.
 */
export function assertJwtSecret(secret: string): void {
	const trimmed = secret.trim()

	if (!trimmed) {
		throw new Error('JWT_SECRET must not be empty')
	}

	if (trimmed === EXAMPLE_JWT_SECRET) {
		throw new Error('JWT_SECRET must not use the example placeholder; generate one with: openssl rand -base64 48')
	}

	if (trimmed.length < MIN_JWT_SECRET_LENGTH) {
		throw new Error(`JWT_SECRET must be at least ${MIN_JWT_SECRET_LENGTH} characters`)
	}
}

/**
 * Rejects unauthenticated Mongo URLs in production-like environments.
 */
export function assertDatabaseUrl(url: string, environment: string): void {
	const trimmed = url.trim()

	if (!trimmed) {
		throw new Error('DATABASE_URL must not be empty')
	}

	const env = environment.trim().toLowerCase()
	if (!isProductionEnvironment(environment)) {
		return
	}

	if (!DATABASE_URL_WITH_CREDENTIALS.test(trimmed)) {
		throw new Error('DATABASE_URL must include credentials (user:password@host) when ENVIRONMENT=prod')
	}

	const password = passwordFromDatabaseUrl(trimmed)
	if (password === EXAMPLE_MONGO_ROOT_PASSWORD) {
		throw new Error(
			'DATABASE_URL must not use the example Mongo password; generate one with: openssl rand -base64 24'
		)
	}

	const mongoRootPassword = process.env.MONGO_ROOT_PASSWORD?.trim()
	if (mongoRootPassword === EXAMPLE_MONGO_ROOT_PASSWORD) {
		throw new Error('MONGO_ROOT_PASSWORD must not use the example placeholder when ENVIRONMENT=prod')
	}
}

/**
 * Valida variáveis de ambiente obrigatórias na inicialização.
 */
export function validateEnv(): void {
	const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key])

	if (missing.length > 0) {
		throw new Error(`Missing required environment variables: ${missing.join(', ')}`)
	}

	assertJwtSecret(process.env.JWT_SECRET ?? '')
	assertDatabaseUrl(process.env.DATABASE_URL ?? '', process.env.ENVIRONMENT ?? '')
	assertStorageEndpoint()
	assertEmailConfig(getEmailConfig())
	assertAppBaseUrl()
	assertGoogleOAuthFakeUrl()
	getTrustedProxy()
	getHstsIncludeSubDomains()
	assertAiConfig(getAiConfig())
	assertVapidConfig(process.env)
	assertTurnstileConfig(process.env)
	assertStripeConfig(process.env)
	assertAnalyticsConfig(process.env)
	assertIndexNowKey(process.env)
	assertTwoFactorConfig(process.env)
}

export function getJwtSecret(): Uint8Array {
	const secret = process.env.JWT_SECRET
	if (secret === undefined) {
		throw new Error('Missing JWT_SECRET')
	}
	assertJwtSecret(secret)
	return new TextEncoder().encode(secret.trim())
}

export function getJwtIssuer(): string {
	const issuer = process.env.JWT_ISSUER?.trim()
	return issuer || DEFAULT_JWT_ISSUER
}

export function getJwtAudience(): string {
	const audience = process.env.JWT_AUDIENCE?.trim()
	return audience || DEFAULT_JWT_AUDIENCE
}

export function getJwtTtlSeconds(): number {
	return Number(process.env.JWT_TTL_SECONDS ?? 60 * 60 * 24 * 7)
}

export function getStorageConfig(): StorageConfig {
	const spacesEndpoint = process.env.SPACES_ENDPOINT ?? ''
	const spacesBucket = process.env.SPACES_BUCKET ?? ''
	const spacesAccessKeyId = process.env.SPACES_ACCESS_KEY_ID ?? ''
	const spacesSecretAccessKey = process.env.SPACES_SECRET_ACCESS_KEY ?? ''
	const environment = process.env.ENVIRONMENT ?? 'dev'
	const spacesPublicBaseUrl =
		process.env.SPACES_PUBLIC_BASE_URL || defaultStoragePublicBaseUrl(spacesBucket, spacesEndpoint)

	return {
		spacesEndpoint,
		spacesBucket,
		spacesAccessKeyId,
		spacesSecretAccessKey,
		spacesPublicBaseUrl,
		environment,
	}
}

/** Storage por `http://` (Compose, `npm run demo`) manda as fotos e as URLs assinadas sem cifra: nunca em produção. */
export function assertStorageEndpoint(env: NodeJS.ProcessEnv = process.env): void {
	const endpoint = env.SPACES_ENDPOINT ?? ''
	if (!endpoint.includes('://')) return
	if (!endpoint.startsWith('http://') || !URL.canParse(endpoint)) {
		throw new Error(
			'SPACES_ENDPOINT must be a host (nyc3.digitaloceanspaces.com) or, for local storage, an http:// origin'
		)
	}
	if (isProductionEnvironment(env.ENVIRONMENT ?? '')) {
		throw new Error('SPACES_ENDPOINT must not use http:// when ENVIRONMENT=prod')
	}
}

function parseEmailProvider(raw: string | undefined): EmailProviderName {
	const value = (raw ?? '').trim().toLowerCase()
	if (!value) {
		return 'none'
	}
	if (!EMAIL_PROVIDERS.has(value)) {
		throw new Error(`EMAIL_PROVIDER must be one of: brevo, none, disabled (got "${raw}")`)
	}
	return value as EmailProviderName
}

function parsePositiveInt(raw: string | undefined, fallback: number, name: string): number {
	if (raw === undefined || raw.trim() === '') {
		return fallback
	}
	const n = Number(raw)
	if (!Number.isFinite(n) || n <= 0) {
		throw new Error(`${name} must be a positive number`)
	}
	return Math.floor(n)
}

/**
 * Reads email provider config. Does not throw for incomplete brevo keys —
 * call {@link assertEmailConfig} at boot (via validateEnv) or before send.
 */
export function getEmailConfig(env: NodeJS.ProcessEnv = process.env): EmailConfig {
	const provider = parseEmailProvider(env.EMAIL_PROVIDER)
	const fromName = env.EMAIL_FROM_NAME?.trim()
	return {
		provider,
		from: env.EMAIL_FROM?.trim() ?? '',
		fromName: fromName || undefined,
		timeoutMs: parsePositiveInt(env.EMAIL_TIMEOUT_MS, DEFAULT_EMAIL_TIMEOUT_MS, 'EMAIL_TIMEOUT_MS'),
		brevoApiKey: env.BREVO_API_KEY?.trim() ?? '',
		brevoApiBaseUrl: env.BREVO_API_BASE_URL?.trim() || DEFAULT_BREVO_API_BASE_URL,
		brevoSandbox: env.BREVO_SANDBOX?.trim().toLowerCase() === 'true',
	}
}

/**
 * Enforces email env rules:
 * - production-like: EMAIL_PROVIDER cannot be none/disabled
 * - provider=brevo: EMAIL_FROM + BREVO_API_KEY required
 */
export function assertEmailConfig(config: EmailConfig, environment: string = process.env.ENVIRONMENT ?? ''): void {
	const productionLike = isProductionEnvironment(environment) || process.env.NODE_ENV === 'production'

	if (productionLike && (config.provider === 'none' || config.provider === 'disabled')) {
		throw new Error('EMAIL_PROVIDER=none|disabled is not allowed in production-like environments')
	}

	if (config.provider !== 'brevo') {
		return
	}

	if (!config.from) {
		throw new Error('EMAIL_FROM is required when EMAIL_PROVIDER=brevo')
	}
	if (!config.brevoApiKey) {
		throw new Error('BREVO_API_KEY is required when EMAIL_PROVIDER=brevo')
	}
}

export const AI_VENDOR_NAMES = ['anthropic', 'openai'] as const
export type AiVendorName = (typeof AI_VENDOR_NAMES)[number]

export type AiVendorConfig = {
	name: AiVendorName
	apiKey: string
	/** Modelo de cada função: `<FORNECEDOR>_MODEL_<FUNÇÃO>`, depois `<FORNECEDOR>_TEXT_MODEL`, depois o padrão. */
	models: Record<AiOperation, string>
	timeoutMs: number
}

export type AiConfig = {
	/** Em ordem de preferência: o segundo só é chamado quando o primeiro cai. */
	vendors: AiVendorConfig[]
	/** Tokens que cada pessoa pode usar em 24 horas. */
	dailyTokensPerUser: number
}

export const DEFAULT_AI_TEXT_MODELS: Record<AiVendorName, string> = {
	anthropic: 'claude-haiku-5-5',
	openai: 'gpt-5.4-mini',
}
const DEFAULT_AI_TIMEOUT_MS = 30_000
const DEFAULT_AI_USER_DAILY_TOKENS = 100_000

function parseAiVendorNames(raw: string | undefined): AiVendorName[] {
	const value = raw?.trim().toLowerCase() || 'none'
	if (value === 'none') return []

	const names = value.split(',').map((name) => name.trim())
	const known = names.filter((name): name is AiVendorName => (AI_VENDOR_NAMES as readonly string[]).includes(name))
	if (known.length !== names.length || new Set(known).size !== known.length) {
		throw new Error(
			`AI_PROVIDER must be none or a comma-separated list, without repeats, of: ${AI_VENDOR_NAMES.join(', ')}`
		)
	}
	return known
}

function readAiModels(vendor: AiVendorName, env: NodeJS.ProcessEnv): Record<AiOperation, string> {
	const prefix = vendor.toUpperCase()
	const textModel = env[`${prefix}_TEXT_MODEL`]?.trim() || DEFAULT_AI_TEXT_MODELS[vendor]
	const entries = Object.entries(AI_OPERATIONS).map(([key, operation]) => [
		operation,
		env[`${prefix}_MODEL_${key}`]?.trim() || textModel,
	])
	return Object.fromEntries(entries) as Record<AiOperation, string>
}

/**
 * Reads AI env. O default é `AI_PROVIDER=none`: o app sobe sem chave e o AI Service responde 503.
 * Chave ausente só é recusada em {@link assertAiConfig} (boot via validateEnv).
 */
export function getAiConfig(env: NodeJS.ProcessEnv = process.env): AiConfig {
	const timeoutMs = parsePositiveInt(env.AI_TIMEOUT_MS, DEFAULT_AI_TIMEOUT_MS, 'AI_TIMEOUT_MS')
	return {
		vendors: parseAiVendorNames(env.AI_PROVIDER).map((name) => ({
			name,
			apiKey: env[`${name.toUpperCase()}_API_KEY`]?.trim() ?? '',
			models: readAiModels(name, env),
			timeoutMs,
		})),
		dailyTokensPerUser: parsePositiveInt(
			env.AI_USER_DAILY_TOKENS,
			DEFAULT_AI_USER_DAILY_TOKENS,
			'AI_USER_DAILY_TOKENS'
		),
	}
}

export function assertAiConfig(config: AiConfig): void {
	for (const vendor of config.vendors) {
		if (!vendor.apiKey) {
			throw new Error(`${vendor.name.toUpperCase()}_API_KEY is required when AI_PROVIDER includes ${vendor.name}`)
		}
	}
}

/** True quando há fornecedor configurado; a flag `ai_enabled` decide se ele é usado. */
export function isAIReady(config: AiConfig = getAiConfig()): boolean {
	return config.vendors.length > 0 && config.vendors.every((vendor) => Boolean(vendor.apiKey))
}

export type VapidConfig = {
	publicKey: string
	privateKey: string
	subject: string
}

const VAPID_ENV_KEYS = ['VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'] as const

/**
 * Sufixos de host aceitos como `endpoint` de push. O servidor faz POST nesse endpoint, então ele precisa ser
 * de um serviço de push conhecido (nunca um host arbitrário: SSRF). `WEB_PUSH_ALLOWED_HOSTS` acrescenta outros.
 */
export const DEFAULT_PUSH_HOST_SUFFIXES = [
	'fcm.googleapis.com',
	'push.services.mozilla.com',
	'notify.windows.com',
	'push.apple.com',
] as const

export function getPushAllowedHostSuffixes(env: NodeJS.ProcessEnv = process.env): string[] {
	const extra = (env.WEB_PUSH_ALLOWED_HOSTS ?? '')
		.split(',')
		.map((item) => item.trim().toLowerCase().replace(/^\./, ''))
		.filter(Boolean)
	return [...new Set([...DEFAULT_PUSH_HOST_SUFFIXES, ...extra])]
}

/**
 * 2FA (TOTP) só liga com `TWO_FACTOR_ENCRYPTION_KEY` (32 bytes em base64): é a chave que cifra o segredo no banco.
 * Sem ela o app funciona sem 2FA; contas que já ativaram não conseguem entrar até a chave voltar.
 */
export function getTwoFactorKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
	return parseTwoFactorKey(env.TWO_FACTOR_ENCRYPTION_KEY)
}

export function isTwoFactorAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
	return getTwoFactorKey(env) !== null
}

/** Chave presente mas inválida é erro de deploy: recusa o boot em vez de ligar o 2FA com uma chave que não cifra. */
export function assertTwoFactorConfig(env: NodeJS.ProcessEnv = process.env): void {
	if (env.TWO_FACTOR_ENCRYPTION_KEY?.trim() && !getTwoFactorKey(env)) {
		throw new Error(TWO_FACTOR_KEY_ERROR)
	}
}

/** Web Push só liga com as três variáveis; sem elas devolve `null` e o app funciona só com o sino. */
export function getVapidConfig(env: NodeJS.ProcessEnv = process.env): VapidConfig | null {
	const [publicKey, privateKey, subject] = VAPID_ENV_KEYS.map((key) => env[key]?.trim() ?? '')
	if (!publicKey || !privateKey || !subject) {
		return null
	}
	return { publicKey, privateKey, subject }
}

/** Configuração parcial é erro de deploy (push ligado pela metade): recusa o boot em vez de falhar em silêncio. */
export function assertVapidConfig(env: NodeJS.ProcessEnv = process.env): void {
	const present = VAPID_ENV_KEYS.filter((key) => Boolean(env[key]?.trim()))
	if (present.length === 0) {
		return
	}
	if (present.length < VAPID_ENV_KEYS.length) {
		throw new Error('VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and VAPID_SUBJECT must be set together')
	}
	const subject = env.VAPID_SUBJECT?.trim() ?? ''
	if (!subject.startsWith('mailto:') && !subject.startsWith('https://')) {
		throw new Error('VAPID_SUBJECT must start with mailto: or https://')
	}
}

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

export type TurnstileConfig = {
	siteKey: string
	secretKey: string
	verifyUrl: string
	/** As chaves públicas de teste da Cloudflare aceitam qualquer um. */
	acceptTestingKeys: boolean
}

/** Captcha do cadastro, do login e da recuperação de senha. Só liga com as duas chaves; sem elas devolve `null`. */
export function getTurnstileConfig(env: NodeJS.ProcessEnv = process.env): TurnstileConfig | null {
	const siteKey = env.TURNSTILE_SITE_KEY?.trim()
	const secretKey = env.TURNSTILE_SECRET_KEY?.trim()
	if (!siteKey || !secretKey) return null
	return {
		siteKey,
		secretKey,
		verifyUrl: env.TURNSTILE_FAKE_URL?.trim() || TURNSTILE_VERIFY_URL,
		acceptTestingKeys: !isProductionEnvironment(env.ENVIRONMENT ?? ''),
	}
}

/** Com uma chave só, o captcha ficaria desligado sem ninguém notar: recusa o boot. */
export function assertTurnstileConfig(env: NodeJS.ProcessEnv = process.env): void {
	if (Boolean(env.TURNSTILE_SITE_KEY?.trim()) !== Boolean(env.TURNSTILE_SECRET_KEY?.trim())) {
		throw new Error('TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set together')
	}
	assertFakeUrl('TURNSTILE_FAKE_URL', env)
}

export type StripeConfig = {
	secretKey: string
	webhookSecret: string
	/** Stripe simulada (`npm run demo` e E2E). */
	fakeUrl?: string
}

/** Pagamentos. Só ligam com as duas chaves; sem elas devolve `null` e a loja não existe. */
export function getStripeConfig(env: NodeJS.ProcessEnv = process.env): StripeConfig | null {
	const secretKey = env.STRIPE_SECRET_KEY?.trim()
	const webhookSecret = env.STRIPE_WEBHOOK_SECRET?.trim()
	if (!secretKey || !webhookSecret) return null
	return { secretKey, webhookSecret, fakeUrl: env.STRIPE_FAKE_URL?.trim() || undefined }
}

/** Com chave de teste em produção, qualquer cartão de teste compraria de graça. */
export function assertStripeConfig(env: NodeJS.ProcessEnv = process.env): void {
	const secretKey = env.STRIPE_SECRET_KEY?.trim()
	if (Boolean(secretKey) !== Boolean(env.STRIPE_WEBHOOK_SECRET?.trim())) {
		throw new Error('STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET must be set together')
	}
	if (secretKey && /^(sk|rk)_test_/.test(secretKey) && isProductionEnvironment(env.ENVIRONMENT ?? '')) {
		throw new Error('STRIPE_SECRET_KEY must be a live key when ENVIRONMENT=prod')
	}
	assertFakeUrl('STRIPE_FAKE_URL', env)
}

export type AnalyticsConfig = {
	scriptUrl: string
	/** Origem do script, que também recebe as visitas: a CSP só libera esta. */
	origin: string
	websiteId: string
}

/** Métricas sem cookies (Umami). Só ligam com as duas variáveis; sem elas devolve `null` e nada externo carrega. */
export function getAnalyticsConfig(env: NodeJS.ProcessEnv = process.env): AnalyticsConfig | null {
	const scriptUrl = env.ANALYTICS_SCRIPT_URL?.trim()
	const websiteId = env.ANALYTICS_WEBSITE_ID?.trim()
	if (!scriptUrl || !websiteId) return null
	return { scriptUrl, origin: new URL(scriptUrl).origin, websiteId }
}

export function assertAnalyticsConfig(env: NodeJS.ProcessEnv = process.env): void {
	const raw = env.ANALYTICS_SCRIPT_URL?.trim()
	if (Boolean(raw) !== Boolean(env.ANALYTICS_WEBSITE_ID?.trim())) {
		throw new Error('ANALYTICS_SCRIPT_URL and ANALYTICS_WEBSITE_ID must be set together')
	}
	if (!raw) return
	const url = URL.canParse(raw) ? new URL(raw) : null
	const localHttp =
		url?.protocol === 'http:' &&
		LOOPBACK_HOSTNAMES.has(url.hostname) &&
		!isProductionEnvironment(env.ENVIRONMENT ?? '')
	if (url?.protocol !== 'https:' && !localHttp) {
		throw new Error('ANALYTICS_SCRIPT_URL must be an https URL (http only for localhost, outside prod)')
	}
}

/** Chave do IndexNow, que o app publica em `/<chave>.txt`. Não é segredo. */
export function getIndexNowKey(env: NodeJS.ProcessEnv = process.env): string | null {
	return env.INDEXNOW_KEY?.trim() || null
}

export function assertIndexNowKey(env: NodeJS.ProcessEnv = process.env): void {
	const key = getIndexNowKey(env)
	if (key && !/^[A-Za-z0-9-]{8,128}$/.test(key)) {
		throw new Error('INDEXNOW_KEY must have 8 to 128 characters (letters, digits and dashes)')
	}
}

export function getAppBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
	const raw = env.APP_BASE_URL?.trim() || DEFAULT_APP_BASE_URL
	return raw.replace(/\/$/, '')
}

const TRUSTED_PROXIES = ['none', 'cloudflare', 'digitalocean'] as const

export type TrustedProxy = (typeof TRUSTED_PROXIES)[number]

/** Rede cujo cabeçalho de IP o app aceita (`src/utils/clientIp.ts`). Valor desconhecido lança: o boot recusa subir. */
export function getTrustedProxy(env: NodeJS.ProcessEnv = process.env): TrustedProxy {
	const raw = env.TRUSTED_PROXY?.trim().toLowerCase() || 'none'
	const proxy = TRUSTED_PROXIES.find((name) => name === raw)
	if (!proxy) {
		throw new Error(`TRUSTED_PROXY must be one of: ${TRUSTED_PROXIES.join(', ')} (got "${raw}")`)
	}
	return proxy
}

/** HSTS também nos subdomínios. Desligado por padrão: obrigaria HTTPS em todo subdomínio, até nos de outros sistemas. */
export function getHstsIncludeSubDomains(env: NodeJS.ProcessEnv = process.env): boolean {
	const raw = env.HSTS_INCLUDE_SUBDOMAINS?.trim().toLowerCase() || 'false'
	if (raw !== 'true' && raw !== 'false') {
		throw new Error(`HSTS_INCLUDE_SUBDOMAINS must be true or false (got "${raw}")`)
	}
	return raw === 'true'
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Em produção o app só sabe a própria origem por `APP_BASE_URL`: atrás de um proxy, a URL que chega ao Node é a
 * interna (`0.0.0.0:3000`). Sem ela o login responde 403, por isso o boot recusa subir.
 * `http` só passa em loopback com `ENVIRONMENT` que não seja de produção (E2E, `npm run start` local).
 */
export function assertAppBaseUrl(env: NodeJS.ProcessEnv = process.env): void {
	const production = isProductionEnvironment(env.ENVIRONMENT ?? '')
	const raw = env.APP_BASE_URL?.trim()

	if (!raw) {
		if (production || env.NODE_ENV === 'production') {
			throw new Error('APP_BASE_URL is required in production-like environments (public https origin of the app)')
		}
		return
	}

	const url = URL.canParse(raw) ? new URL(raw) : null
	if (!url || !['http:', 'https:'].includes(url.protocol)) {
		throw new Error('APP_BASE_URL must be an absolute http(s) URL')
	}
	// O valor cru vai para os links dos e-mails: caminho, lista ou esquema repetido quebrariam sem aviso.
	if (raw.replace(/\/$/, '').toLowerCase() !== url.origin) {
		throw new Error('APP_BASE_URL must be only the origin, e.g. https://app.example.com')
	}

	const localHttpAllowed = !production && LOOPBACK_HOSTNAMES.has(url.hostname)
	if ((production || env.NODE_ENV === 'production') && url.protocol !== 'https:' && !localHttpAllowed) {
		throw new Error('APP_BASE_URL must use https in production-like environments')
	}
}

const DEFAULT_GOOGLE_OAUTH_TIMEOUT_MS = 10_000

export type GoogleOAuthConfig = {
	clientId: string
	clientSecret: string
	redirectUri: string
	timeoutMs: number
	/** Google simulado (`npm run demo` e E2E). */
	fakeUrl?: string
}

/** Quem responde nesse endereço decide quem entra: só vale na própria máquina e fora de produção. */
export function assertGoogleOAuthFakeUrl(env: NodeJS.ProcessEnv = process.env): void {
	assertFakeUrl('GOOGLE_OAUTH_FAKE_URL', env)
}

function assertFakeUrl(name: string, env: NodeJS.ProcessEnv): void {
	const raw = env[name]?.trim()
	if (!raw) return
	const local = URL.canParse(raw) && LOOPBACK_HOSTNAMES.has(new URL(raw).hostname)
	if (!local || isProductionEnvironment(env.ENVIRONMENT ?? '')) {
		throw new Error(`${name} only works on localhost with ENVIRONMENT other than prod`)
	}
}

/**
 * Reads optional Google OAuth env. Incomplete config is allowed — readiness is false.
 * Invalid TIMEOUT_MS falls back to default (does not throw).
 */
export function getGoogleOAuthConfig(env: NodeJS.ProcessEnv = process.env): GoogleOAuthConfig {
	const rawTimeout = env.GOOGLE_OAUTH_TIMEOUT_MS?.trim()
	let timeoutMs = DEFAULT_GOOGLE_OAUTH_TIMEOUT_MS
	if (rawTimeout) {
		const n = Number(rawTimeout)
		if (Number.isFinite(n) && n > 0) {
			timeoutMs = Math.floor(n)
		}
	}

	return {
		clientId: env.GOOGLE_OAUTH_CLIENT_ID?.trim() ?? '',
		clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() ?? '',
		redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI?.trim() ?? '',
		timeoutMs,
		fakeUrl: env.GOOGLE_OAUTH_FAKE_URL?.trim().replace(/\/$/, '') || undefined,
	}
}

/** True when Client ID, Secret and Redirect URI are all non-empty. */
export function isGoogleOAuthReady(config: GoogleOAuthConfig = getGoogleOAuthConfig()): boolean {
	return Boolean(config.clientId && config.clientSecret && config.redirectUri)
}

/**
 * Returns configured Google OAuth or throws. Use only on OAuth routes after readiness check.
 */
export function requireGoogleOAuthConfig(env: NodeJS.ProcessEnv = process.env): GoogleOAuthConfig {
	const config = getGoogleOAuthConfig(env)
	if (!isGoogleOAuthReady(config)) {
		throw new Error('Google OAuth is not configured')
	}
	return config
}
