import {
	EXAMPLE_JWT_SECRET,
	EXAMPLE_MONGO_ROOT_PASSWORD,
	assertAppBaseUrl,
	assertDatabaseUrl,
	assertAnalyticsConfig,
	assertGoogleOAuthFakeUrl,
	assertIndexNowKey,
	getAnalyticsConfig,
	assertStripeConfig,
	assertTurnstileConfig,
	getStripeConfig,
	getTurnstileConfig,
	assertStorageEndpoint,
	getStorageConfig,
	assertAiConfig,
	assertVapidConfig,
	getPushAllowedHostSuffixes,
	getHstsIncludeSubDomains,
	getTrustedProxy,
	getVapidConfig,
	assertEmailConfig,
	getAiConfig,
	assertJwtSecret,
	getEmailConfig,
	getGoogleOAuthConfig,
	getJwtAudience,
	getJwtIssuer,
	getJwtSecret,
	isAIReady,
	isGoogleOAuthReady,
	validateEnv,
} from '@/config/env'

const STRONG_SECRET = 'a'.repeat(32)

function stubRequiredEnv(overrides: Record<string, string | undefined> = {}) {
	const base: Record<string, string> = {
		DATABASE_URL: 'mongodb://localhost:27017/mongo',
		CACHE_LIFETIME_SECONDS: '21600',
		JWT_SECRET: STRONG_SECRET,
		SPACES_ENDPOINT: 'nyc3.digitaloceanspaces.com',
		SPACES_BUCKET: 'app',
		SPACES_ACCESS_KEY_ID: 'key',
		SPACES_SECRET_ACCESS_KEY: 'secret',
		ENVIRONMENT: 'dev',
		EMAIL_PROVIDER: 'none',
	}

	const keys = new Set([...Object.keys(base), ...Object.keys(overrides)])
	for (const key of keys) {
		const value = key in overrides ? overrides[key] : base[key]
		if (value === undefined) {
			delete process.env[key]
		} else {
			process.env[key] = value
		}
	}
}

describe('assertJwtSecret', () => {
	it('rejeita vazio', () => {
		expect(() => assertJwtSecret('')).toThrow('JWT_SECRET must not be empty')
	})

	it('rejeita só whitespace', () => {
		expect(() => assertJwtSecret('   ')).toThrow('JWT_SECRET must not be empty')
	})

	it('rejeita o placeholder do .env.example', () => {
		expect(() => assertJwtSecret(EXAMPLE_JWT_SECRET)).toThrow('example placeholder')
		expect(() => assertJwtSecret(`  ${EXAMPLE_JWT_SECRET}  `)).toThrow('example placeholder')
	})

	it('rejeita secretos curtos', () => {
		expect(() => assertJwtSecret('short')).toThrow('at least 32')
		expect(() => assertJwtSecret('a'.repeat(16))).toThrow('at least 32')
		expect(() => assertJwtSecret('a'.repeat(31))).toThrow('at least 32')
	})

	it('aceita 32+ caracteres que não sejam o example', () => {
		expect(() => assertJwtSecret(STRONG_SECRET)).not.toThrow()
		expect(() => assertJwtSecret(`${STRONG_SECRET}-extra`)).not.toThrow()
	})
})

describe('assertDatabaseUrl', () => {
	it('aceita URL sem credencial em dev', () => {
		expect(() => assertDatabaseUrl('mongodb://localhost:27017/mongo', 'dev')).not.toThrow()
	})

	it('rejeita URL sem credencial em prod', () => {
		expect(() => assertDatabaseUrl('mongodb://localhost:27017/mongo', 'prod')).toThrow('credentials')
	})

	it('aceita URL com credencial em prod', () => {
		expect(() =>
			assertDatabaseUrl('mongodb://mongo:secret@localhost:27717/mongo?authSource=admin', 'prod')
		).not.toThrow()
	})

	it('rejeita senha example em prod', () => {
		expect(() =>
			assertDatabaseUrl(
				`mongodb://mongo:${EXAMPLE_MONGO_ROOT_PASSWORD}@localhost:27717/mongo?authSource=admin`,
				'prod'
			)
		).toThrow('example Mongo password')
	})
})

describe('validateEnv', () => {
	const originalEnv = { ...process.env }

	afterEach(() => {
		process.env = { ...originalEnv }
	})

	it('falha quando JWT_SECRET é o example', () => {
		stubRequiredEnv({ JWT_SECRET: EXAMPLE_JWT_SECRET })
		expect(() => validateEnv()).toThrow('example placeholder')
	})

	it('falha quando JWT_SECRET é curto', () => {
		stubRequiredEnv({ JWT_SECRET: 'a'.repeat(31) })
		expect(() => validateEnv()).toThrow('at least 32')
	})

	it('passa com secret forte e vars obrigatórias', () => {
		stubRequiredEnv()
		expect(() => validateEnv()).not.toThrow()
	})

	it('falha em prod com DATABASE_URL sem credencial', () => {
		stubRequiredEnv({
			ENVIRONMENT: 'prod',
			DATABASE_URL: 'mongodb://localhost:27017/mongo',
			EMAIL_PROVIDER: 'brevo',
			EMAIL_FROM: 'noreply@app.test',
			BREVO_API_KEY: 'key',
		})
		expect(() => validateEnv()).toThrow('credentials')
	})

	it('falha em prod com EMAIL_PROVIDER=none', () => {
		stubRequiredEnv({
			ENVIRONMENT: 'prod',
			DATABASE_URL: 'mongodb://mongo:secret@localhost:27717/mongo?authSource=admin',
			EMAIL_PROVIDER: 'none',
		})
		expect(() => validateEnv()).toThrow('EMAIL_PROVIDER=none|disabled')
	})
})

describe('armazenamento local (http://)', () => {
	const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv

	it('aceita host e, fora de produção, origem http', () => {
		expect(() =>
			assertStorageEndpoint(env({ ENVIRONMENT: 'prod', SPACES_ENDPOINT: 'nyc3.example.com' }))
		).not.toThrow()
		expect(() =>
			assertStorageEndpoint(env({ ENVIRONMENT: 'dev', SPACES_ENDPOINT: 'http://127.0.0.1:9000' }))
		).not.toThrow()
	})

	it.each([
		['http em produção', { ENVIRONMENT: 'prod', SPACES_ENDPOINT: 'http://127.0.0.1:9000' }, 'ENVIRONMENT=prod'],
		[
			'https:// no lugar do host',
			{ ENVIRONMENT: 'dev', SPACES_ENDPOINT: 'https://nyc3.example.com' },
			'must be a host',
		],
	])('recusa %s', (_name, values, message) => {
		expect(() => assertStorageEndpoint(env(values))).toThrow(message)
	})

	it('a URL pública padrão leva o bucket no caminho', () => {
		const original = { ...process.env }
		Object.assign(process.env, {
			SPACES_ENDPOINT: 'http://127.0.0.1:9000',
			SPACES_BUCKET: 'app',
			SPACES_PUBLIC_BASE_URL: '',
		})
		expect(getStorageConfig().spacesPublicBaseUrl).toBe('http://127.0.0.1:9000/app')
		process.env.SPACES_ENDPOINT = 'nyc3.example.com'
		expect(getStorageConfig().spacesPublicBaseUrl).toBe('https://app.nyc3.example.com')
		process.env = original
	})
})

describe('assertGoogleOAuthFakeUrl', () => {
	const check = (url: string, environment = 'dev') =>
		assertGoogleOAuthFakeUrl({
			ENVIRONMENT: environment,
			GOOGLE_OAUTH_FAKE_URL: url,
		} as unknown as NodeJS.ProcessEnv)

	it('só vale na própria máquina e fora de produção', () => {
		expect(() => check('')).not.toThrow()
		expect(() => check('http://127.0.0.1:3201/google')).not.toThrow()
		expect(() => check('http://127.0.0.1:3201/google', 'prod')).toThrow('only works on localhost')
		expect(() => check('https://google.example.com')).toThrow('only works on localhost')
		expect(() => check('http://localhost.example.com')).toThrow('only works on localhost')
		expect(() => check('isto não é url')).toThrow('only works on localhost')
	})
})

describe('Turnstile', () => {
	const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv
	const keys = { TURNSTILE_SITE_KEY: 'site', TURNSTILE_SECRET_KEY: 'segredo' }

	it('só liga com as duas chaves', () => {
		expect(getTurnstileConfig(env({}))).toBeNull()
		expect(getTurnstileConfig(env(keys))).toEqual({
			siteKey: 'site',
			secretKey: 'segredo',
			verifyUrl: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
			acceptTestingKeys: true,
		})
		expect(getTurnstileConfig(env({ ...keys, ENVIRONMENT: 'prod' }))?.acceptTestingKeys).toBe(false)
	})

	it('recusa o boot com uma chave só, ou com o siteverify simulado em produção', () => {
		expect(() => assertTurnstileConfig(env({}))).not.toThrow()
		expect(() => assertTurnstileConfig(env(keys))).not.toThrow()
		expect(() => assertTurnstileConfig(env({ TURNSTILE_SITE_KEY: 'site' }))).toThrow('must be set together')
		expect(() => assertTurnstileConfig(env({ TURNSTILE_SECRET_KEY: 'segredo' }))).toThrow('must be set together')
		const fake = { ...keys, TURNSTILE_FAKE_URL: 'http://127.0.0.1:3101/turnstile/siteverify' }
		expect(() => assertTurnstileConfig(env({ ...fake, ENVIRONMENT: 'dev' }))).not.toThrow()
		expect(() => assertTurnstileConfig(env({ ...fake, ENVIRONMENT: 'prod' }))).toThrow('only works on localhost')
	})
})

describe('métricas e IndexNow', () => {
	const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv
	const metrics = { ANALYTICS_SCRIPT_URL: 'https://metricas.example.com/js/s.js', ANALYTICS_WEBSITE_ID: 'site' }

	it('as métricas só ligam com as duas variáveis', () => {
		expect(getAnalyticsConfig(env({}))).toBeNull()
		expect(getAnalyticsConfig(env(metrics))).toEqual({
			scriptUrl: metrics.ANALYTICS_SCRIPT_URL,
			origin: 'https://metricas.example.com',
			websiteId: 'site',
		})
	})

	it('recusa o boot com uma só, ou com endereço sem https', () => {
		expect(() => assertAnalyticsConfig(env({}))).not.toThrow()
		expect(() => assertAnalyticsConfig(env(metrics))).not.toThrow()
		expect(() => assertAnalyticsConfig(env({ ANALYTICS_WEBSITE_ID: 'site' }))).toThrow('must be set together')
		for (const url of ['/script.js', 'http://metricas.example.com/s.js', 'data:text/javascript,1']) {
			expect(() => assertAnalyticsConfig(env({ ...metrics, ANALYTICS_SCRIPT_URL: url }))).toThrow('https URL')
		}
		const local = { ...metrics, ANALYTICS_SCRIPT_URL: 'http://localhost:3001/script.js' }
		expect(() => assertAnalyticsConfig(env(local))).not.toThrow()
		expect(() => assertAnalyticsConfig(env({ ...local, ENVIRONMENT: 'prod' }))).toThrow('https URL')
	})

	it('recusa o boot com chave do IndexNow fora do formato', () => {
		expect(() => assertIndexNowKey(env({}))).not.toThrow()
		expect(() => assertIndexNowKey(env({ INDEXNOW_KEY: 'a1b2c3d4-e5' }))).not.toThrow()
		expect(() => assertIndexNowKey(env({ INDEXNOW_KEY: 'curta' }))).toThrow('INDEXNOW_KEY')
		expect(() => assertIndexNowKey(env({ INDEXNOW_KEY: '../segredo' }))).toThrow('INDEXNOW_KEY')
	})
})

describe('Stripe', () => {
	const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv
	const keys = { STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_WEBHOOK_SECRET: 'whsec_x' }

	it('só liga com as duas chaves', () => {
		expect(getStripeConfig(env({}))).toBeNull()
		expect(getStripeConfig(env(keys))).toEqual({ secretKey: 'sk_test_x', webhookSecret: 'whsec_x' })
	})

	it('recusa o boot com uma chave só, com chave de teste em produção e com a Stripe simulada em produção', () => {
		const live = { ...keys, STRIPE_SECRET_KEY: 'sk_live_x', ENVIRONMENT: 'prod' }
		expect(() => assertStripeConfig(env({}))).not.toThrow()
		expect(() => assertStripeConfig(env(keys))).not.toThrow()
		expect(() => assertStripeConfig(env(live))).not.toThrow()
		expect(() => assertStripeConfig(env({ STRIPE_SECRET_KEY: 'sk_live_x' }))).toThrow('must be set together')
		expect(() => assertStripeConfig(env({ STRIPE_WEBHOOK_SECRET: 'whsec_x' }))).toThrow('must be set together')
		for (const STRIPE_SECRET_KEY of ['sk_test_x', 'rk_test_x']) {
			expect(() => assertStripeConfig(env({ ...live, STRIPE_SECRET_KEY }))).toThrow('must be a live key')
		}
		expect(() => assertStripeConfig(env({ ...live, STRIPE_FAKE_URL: 'http://127.0.0.1:1' }))).toThrow(
			'only works on localhost'
		)
	})
})

describe('assertAppBaseUrl', () => {
	const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv

	it('dispensa a variável em desenvolvimento', () => {
		expect(() => assertAppBaseUrl(env({ ENVIRONMENT: 'dev', NODE_ENV: 'development' }))).not.toThrow()
	})

	it.each([
		{ ENVIRONMENT: 'prod', NODE_ENV: 'production' },
		{ ENVIRONMENT: 'dev', NODE_ENV: 'production' },
		{ ENVIRONMENT: 'prod', NODE_ENV: 'development' },
	])('exige a variável em %j', (values) => {
		expect(() => assertAppBaseUrl(env(values))).toThrow('APP_BASE_URL is required')
	})

	it.each(['app.example.com', 'ftp://app.example.com'])('recusa %s, que não é URL http(s)', (url) => {
		expect(() => assertAppBaseUrl(env({ ENVIRONMENT: 'dev', APP_BASE_URL: url }))).toThrow('absolute http(s) URL')
	})

	it.each([
		'https://app.example.com/app',
		'https://app.example.com?x=1',
		'https://app.example.com,https://b.example.com',
		'https://https://app.example.com',
		'https:app.example.com',
		'https://user:pass@app.example.com',
	])('recusa %s, que não é só a origem', (url) => {
		expect(() => assertAppBaseUrl(env({ ENVIRONMENT: 'dev', APP_BASE_URL: url }))).toThrow('only the origin')
	})

	it('aceita barra no fim', () => {
		const values = { ENVIRONMENT: 'prod', APP_BASE_URL: 'https://app.example.com/' }
		expect(() => assertAppBaseUrl(env(values))).not.toThrow()
	})

	it('aceita https em produção', () => {
		const values = { ENVIRONMENT: 'prod', NODE_ENV: 'production', APP_BASE_URL: 'https://app.example.com' }
		expect(() => assertAppBaseUrl(env(values))).not.toThrow()
	})

	it.each([
		['prod', 'http://app.example.com'],
		['prod', 'http://localhost:3000'],
		['dev', 'http://app.example.com'],
	])('recusa http no build de produção com ENVIRONMENT=%s e %s', (environment, url) => {
		const values = { ENVIRONMENT: environment, NODE_ENV: 'production', APP_BASE_URL: url }
		expect(() => assertAppBaseUrl(env(values))).toThrow('must use https')
	})

	it.each(['http://localhost:3100', 'http://127.0.0.1:3000', 'http://[::1]:3000'])(
		'aceita %s no build de produção fora do ambiente prod (E2E, npm run start local)',
		(url) => {
			const values = { ENVIRONMENT: 'dev', NODE_ENV: 'production', APP_BASE_URL: url }
			expect(() => assertAppBaseUrl(env(values))).not.toThrow()
		}
	)

	it('roda no validateEnv', () => {
		const originalEnv = { ...process.env }
		stubRequiredEnv({ APP_BASE_URL: 'sem-esquema' })
		expect(() => validateEnv()).toThrow('APP_BASE_URL')
		process.env = originalEnv
	})
})

describe('getTrustedProxy', () => {
	const env = (value?: string) => ({ TRUSTED_PROXY: value }) as unknown as NodeJS.ProcessEnv

	it('é none por padrão e aceita as redes conhecidas', () => {
		expect(getTrustedProxy(env())).toBe('none')
		expect(getTrustedProxy(env(' Cloudflare '))).toBe('cloudflare')
		expect(getTrustedProxy(env('digitalocean'))).toBe('digitalocean')
	})

	it('recusa valor desconhecido, também no boot', () => {
		expect(() => getTrustedProxy(env('true'))).toThrow('TRUSTED_PROXY must be one of')
		const originalEnv = { ...process.env }
		stubRequiredEnv({ TRUSTED_PROXY: 'nginx' })
		expect(() => validateEnv()).toThrow('TRUSTED_PROXY')
		process.env = originalEnv
	})
})

describe('getHstsIncludeSubDomains', () => {
	it('é false por padrão e só aceita true ou false, também no boot', () => {
		const env = (value?: string) => ({ HSTS_INCLUDE_SUBDOMAINS: value }) as unknown as NodeJS.ProcessEnv
		expect(getHstsIncludeSubDomains(env())).toBe(false)
		expect(getHstsIncludeSubDomains(env(' True '))).toBe(true)
		const originalEnv = { ...process.env }
		stubRequiredEnv({ HSTS_INCLUDE_SUBDOMAINS: 'sim' })
		expect(() => validateEnv()).toThrow('HSTS_INCLUDE_SUBDOMAINS must be true or false')
		process.env = originalEnv
	})
})

describe('getEmailConfig / assertEmailConfig', () => {
	const originalEnv = { ...process.env }

	afterEach(() => {
		process.env = { ...originalEnv }
	})

	it('default provider é none quando EMAIL_PROVIDER omitido', () => {
		delete process.env.EMAIL_PROVIDER
		expect(getEmailConfig().provider).toBe('none')
	})

	it('exige FROM e API key para brevo', () => {
		expect(() =>
			assertEmailConfig({
				provider: 'brevo',
				from: '',
				timeoutMs: 1000,
				brevoApiKey: '',
				brevoApiBaseUrl: 'https://api.brevo.com',
				brevoSandbox: false,
			})
		).toThrow('EMAIL_FROM')
	})
})

describe('getJwtSecret / issuer / audience', () => {
	const originalEnv = { ...process.env }

	afterEach(() => {
		process.env = { ...originalEnv }
	})

	it('usa o secret trimmed na chave HMAC', () => {
		process.env.JWT_SECRET = `  ${STRONG_SECRET}  `
		const encoded = getJwtSecret()
		expect(new TextDecoder().decode(encoded)).toBe(STRONG_SECRET)
	})

	it('usa defaults de iss/aud', () => {
		delete process.env.JWT_ISSUER
		delete process.env.JWT_AUDIENCE
		expect(getJwtIssuer()).toBe('boilerplate-webapp')
		expect(getJwtAudience()).toBe('boilerplate-webapp-web')
	})

	it('respeita JWT_ISSUER e JWT_AUDIENCE', () => {
		process.env.JWT_ISSUER = 'custom-iss'
		process.env.JWT_AUDIENCE = 'custom-aud'
		expect(getJwtIssuer()).toBe('custom-iss')
		expect(getJwtAudience()).toBe('custom-aud')
	})
})

describe('getGoogleOAuthConfig / isGoogleOAuthReady', () => {
	const originalEnv = { ...process.env }

	afterEach(() => {
		process.env = { ...originalEnv }
	})

	it('não está ready sem as três vars', () => {
		delete process.env.GOOGLE_OAUTH_CLIENT_ID
		delete process.env.GOOGLE_OAUTH_CLIENT_SECRET
		delete process.env.GOOGLE_OAUTH_REDIRECT_URI
		expect(isGoogleOAuthReady(getGoogleOAuthConfig())).toBe(false)
	})

	it('está ready com client id, secret e redirect', () => {
		process.env.GOOGLE_OAUTH_CLIENT_ID = 'cid'
		process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'csecret'
		process.env.GOOGLE_OAUTH_REDIRECT_URI = 'http://localhost:3000/api/v1/auth/google/callback'
		const config = getGoogleOAuthConfig()
		expect(isGoogleOAuthReady(config)).toBe(true)
		expect(config.timeoutMs).toBe(10_000)
	})

	it('timeout inválido cai no default sem derrubar', () => {
		process.env.GOOGLE_OAUTH_TIMEOUT_MS = '0'
		expect(getGoogleOAuthConfig().timeoutMs).toBe(10_000)
		process.env.GOOGLE_OAUTH_TIMEOUT_MS = 'abc'
		expect(getGoogleOAuthConfig().timeoutMs).toBe(10_000)
		process.env.GOOGLE_OAUTH_TIMEOUT_MS = '5000'
		expect(getGoogleOAuthConfig().timeoutMs).toBe(5000)
	})
})

describe('getAiConfig', () => {
	const allOperations = (model: string) => ({
		generateText: model,
		summarize: model,
		generateTitle: model,
		classify: model,
	})

	it.each([undefined, '', 'none'])('AI_PROVIDER=%p: sem fornecedor, e o app sobe', (value) => {
		const config = getAiConfig({ AI_PROVIDER: value })
		expect(config).toEqual({ vendors: [], dailyTokensPerUser: 100_000 })
		expect(isAIReady(config)).toBe(false)
		expect(() => assertAiConfig(config)).not.toThrow()
	})

	it('só OpenAI, como antes do fallback', () => {
		const config = getAiConfig({
			AI_PROVIDER: ' OpenAI ',
			OPENAI_API_KEY: ' sk-test ',
			OPENAI_TEXT_MODEL: 'outro-modelo',
			AI_TIMEOUT_MS: '5000',
			AI_USER_DAILY_TOKENS: '2000',
		})
		expect(config).toEqual({
			vendors: [{ name: 'openai', apiKey: 'sk-test', models: allOperations('outro-modelo'), timeoutMs: 5000 }],
			dailyTokensPerUser: 2000,
		})
		expect(isAIReady(config)).toBe(true)
	})

	it('os dois fornecedores ficam na ordem escrita, com os modelos padrão', () => {
		const config = getAiConfig({ AI_PROVIDER: 'openai, anthropic', OPENAI_API_KEY: 'a', ANTHROPIC_API_KEY: 'b' })
		expect(config.vendors).toEqual([
			{ name: 'openai', apiKey: 'a', models: allOperations('gpt-5.4-mini'), timeoutMs: 30_000 },
			{ name: 'anthropic', apiKey: 'b', models: allOperations('claude-haiku-5-5'), timeoutMs: 30_000 },
		])
	})

	it('modelo por função vence o modelo geral do fornecedor', () => {
		const [vendor] = getAiConfig({
			AI_PROVIDER: 'anthropic',
			ANTHROPIC_TEXT_MODEL: 'geral',
			ANTHROPIC_MODEL_SUMMARIZE: 'do-resumo',
			ANTHROPIC_MODEL_GENERATE_TITLE: 'do-titulo',
			OPENAI_MODEL_CLASSIFY: 'de-outro-fornecedor',
		}).vendors
		expect(vendor.models).toEqual({ ...allOperations('geral'), summarize: 'do-resumo', generateTitle: 'do-titulo' })
	})

	it.each(['foo', 'openai,foo', 'openai,openai', 'none,openai', 'openai,'])('recusa AI_PROVIDER=%p', (value) => {
		expect(() => getAiConfig({ AI_PROVIDER: value })).toThrow('AI_PROVIDER must be none or a comma-separated list')
	})

	it('exige a chave de cada fornecedor da lista', () => {
		expect(() => assertAiConfig(getAiConfig({ AI_PROVIDER: 'openai' }))).toThrow('OPENAI_API_KEY is required')
		const onlyOne = getAiConfig({ AI_PROVIDER: 'openai,anthropic', OPENAI_API_KEY: 'a' })
		expect(() => assertAiConfig(onlyOne)).toThrow('ANTHROPIC_API_KEY is required')
		expect(isAIReady(onlyOne)).toBe(false)
	})
})

describe('VAPID (Web Push)', () => {
	const COMPLETE = { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv', VAPID_SUBJECT: 'mailto:ops@example.com' }

	it('sem variáveis o push fica desligado e o boot segue', () => {
		expect(getVapidConfig({})).toBeNull()
		expect(() => assertVapidConfig({})).not.toThrow()
	})

	it('com as três variáveis devolve a configuração', () => {
		expect(getVapidConfig({ ...COMPLETE, VAPID_PUBLIC_KEY: ' pub ' })).toEqual({
			publicKey: 'pub',
			privateKey: 'priv',
			subject: 'mailto:ops@example.com',
		})
		expect(() => assertVapidConfig(COMPLETE)).not.toThrow()
	})

	it('configuração parcial é erro de deploy', () => {
		expect(() => assertVapidConfig({ VAPID_PUBLIC_KEY: 'pub' })).toThrow('must be set together')
		expect(() => assertVapidConfig({ ...COMPLETE, VAPID_PRIVATE_KEY: '' })).toThrow('must be set together')
		expect(getVapidConfig({ VAPID_PUBLIC_KEY: 'pub' })).toBeNull()
	})

	it('o subject precisa ser mailto: ou https://', () => {
		expect(() => assertVapidConfig({ ...COMPLETE, VAPID_SUBJECT: 'https://example.com' })).not.toThrow()
		expect(() => assertVapidConfig({ ...COMPLETE, VAPID_SUBJECT: 'ops@example.com' })).toThrow('mailto:')
	})
})

describe('getPushAllowedHostSuffixes', () => {
	it('por padrão só FCM, Mozilla, Windows e Apple', () => {
		expect(getPushAllowedHostSuffixes({})).toEqual([
			'fcm.googleapis.com',
			'push.services.mozilla.com',
			'notify.windows.com',
			'push.apple.com',
		])
	})

	it('WEB_PUSH_ALLOWED_HOSTS acrescenta sufixos normalizados, sem duplicar', () => {
		const suffixes = getPushAllowedHostSuffixes({
			WEB_PUSH_ALLOWED_HOSTS: ' .Push.Example.com , fcm.googleapis.com ,, ',
		})

		expect(suffixes).toContain('push.example.com')
		expect(suffixes.filter((item) => item === 'fcm.googleapis.com')).toHaveLength(1)
		expect(suffixes).toHaveLength(5)
	})
})
