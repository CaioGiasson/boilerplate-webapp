import { defineConfig, devices } from '@playwright/test'
import { FAKE_STRIPE_WEBHOOK_SECRET } from './scripts/lib/fakeStripe.cjs'
import {
	E2E_ANALYTICS_ORIGIN,
	E2E_CAPTCHA_BASE_URL,
	E2E_CAPTCHA_PORT,
	E2E_BASE_URL,
	E2E_FAKES_PORT,
	E2E_FAKES_URL,
	E2E_IMAGE_BASE_URL,
	E2E_INDEXNOW_KEY,
	E2E_PORT,
	E2E_SWAGGER,
	E2E_TWO_FACTOR_KEY,
	e2eDatabaseUrl,
} from './e2e/support/env'

function appServer(port: number, baseUrl: string, extraEnv: Record<string, string> = {}) {
	return {
		command: 'npm run start',
		url: `${baseUrl}/api/ping`,
		reuseExistingServer: !process.env.CI,
		timeout: 120_000,
		stdout: 'pipe',
		stderr: 'pipe',
		env: {
			...(process.env as Record<string, string>),
			PORT: String(port),
			SERVER_PORT: String(port),
			DATABASE_URL: e2eDatabaseUrl(),
			ENVIRONMENT: 'dev',
			APP_BASE_URL: baseUrl,
			TRUSTED_PROXY: 'none',
			HSTS_INCLUDE_SUBDOMAINS: 'false',
			SPACES_ENDPOINT: E2E_FAKES_URL,
			SPACES_PUBLIC_BASE_URL: E2E_IMAGE_BASE_URL,
			SWAGGER_ENABLED: 'true',
			SWAGGER_USER: E2E_SWAGGER.user,
			SWAGGER_PASSWORD: E2E_SWAGGER.password,
			TWO_FACTOR_ENCRYPTION_KEY: E2E_TWO_FACTOR_KEY,
			JOBS_WORKER: 'off',
			AI_PROVIDER: 'anthropic',
			ANTHROPIC_API_KEY: 'e2e-not-a-real-key',
			ANTHROPIC_BASE_URL: `${E2E_FAKES_URL}/anthropic`,
			GOOGLE_OAUTH_CLIENT_ID: 'e2e',
			GOOGLE_OAUTH_CLIENT_SECRET: 'e2e',
			GOOGLE_OAUTH_REDIRECT_URI: `${baseUrl}/api/v1/auth/google/callback`,
			GOOGLE_OAUTH_FAKE_URL: `${E2E_FAKES_URL}/google`,
			// `next start` é NODE_ENV=production, que recusa EMAIL_PROVIDER=none.
			EMAIL_PROVIDER: 'brevo',
			BREVO_API_KEY: 'e2e-not-a-real-key',
			BREVO_API_BASE_URL: E2E_FAKES_URL,
			EMAIL_FROM: 'e2e@example.test',
			EMAIL_TIMEOUT_MS: '1000',
			LOG_LEVEL: 'error',
			// Vazias, e não ausentes: o `.env` de quem desenvolve pode ter as chaves.
			TURNSTILE_SITE_KEY: '',
			TURNSTILE_SECRET_KEY: '',
			TURNSTILE_FAKE_URL: '',
			ANALYTICS_SCRIPT_URL: '',
			ANALYTICS_WEBSITE_ID: '',
			INDEXNOW_KEY: E2E_INDEXNOW_KEY,
			STRIPE_SECRET_KEY: 'sk_test_e2e',
			STRIPE_WEBHOOK_SECRET: FAKE_STRIPE_WEBHOOK_SECRET,
			STRIPE_FAKE_URL: E2E_FAKES_URL,
			...extraEnv,
		},
	} as const
}

/**
 * E2E contra o app **construído** (`npm run build` antes) e um MongoDB só dos testes (banco `e2e`).
 * Guia: docs/operators/e2e.md.
 *
 *   npm run e2e:prepare   # cria as coleções no banco e2e (prisma db push)
 *   npm run e2e           # sobe o servidor e roda tudo
 *
 * Projetos: `api` (sem navegador, rápido), `ui` (Chromium; `npx playwright install chromium`) e `captcha` (Chromium, num
 * segundo servidor com o Turnstile ligado).
 */
export default defineConfig({
	testDir: './e2e',
	// Contas criadas pelos testes são únicas; um worker evita brigar por limite de requisições e pela porta.
	globalSetup: './e2e/support/globalSetup.ts',
	workers: 1,
	fullyParallel: false,
	forbidOnly: Boolean(process.env.CI),
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
	timeout: 30_000,
	expect: { timeout: 5_000 },
	use: {
		baseURL: E2E_BASE_URL,
		trace: 'retain-on-failure',
	},
	projects: [
		{ name: 'api', testMatch: /api\/.*\.spec\.ts/ },
		{ name: 'ui', testMatch: /ui\/.*\.spec\.ts/, use: { ...devices['Desktop Chrome'], locale: 'pt-BR' } },
		{
			name: 'captcha',
			testMatch: /captcha\/.*\.spec\.ts/,
			use: { ...devices['Desktop Chrome'], locale: 'pt-BR', baseURL: E2E_CAPTCHA_BASE_URL },
		},
	],
	webServer: [
		{
			// E-mail, imagens, Google e IA simulados: nada sai para a internet.
			command: `node scripts/fake-services.mjs ${E2E_FAKES_PORT}`,
			url: `${E2E_FAKES_URL}/messages`,
			reuseExistingServer: !process.env.CI,
		},
		appServer(E2E_PORT, E2E_BASE_URL),
		// O mesmo app com o captcha e as métricas ligados.
		appServer(E2E_CAPTCHA_PORT, E2E_CAPTCHA_BASE_URL, {
			TURNSTILE_SITE_KEY: 'e2e-site-key',
			TURNSTILE_SECRET_KEY: 'e2e-secret-key',
			TURNSTILE_FAKE_URL: `${E2E_FAKES_URL}/turnstile/siteverify`,
			ANALYTICS_SCRIPT_URL: `${E2E_ANALYTICS_ORIGIN}/script.js`,
			ANALYTICS_WEBSITE_ID: 'e2e-site',
			// Sem pagamentos: a loja não existe.
			STRIPE_SECRET_KEY: '',
			STRIPE_WEBHOOK_SECRET: '',
			STRIPE_FAKE_URL: '',
		}),
	],
})
