/**
 * Ambiente do `npm run demo`: todas as variáveis nascem aqui. Nada do `.env` nem do terminal vale, para a demo nunca
 * alcançar um banco ou serviço de verdade. Testado em `tests/scripts/demoEnv.test.ts`.
 */
const { readdirSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { parse } = require('dotenv')
const { randomBytes } = require('node:crypto')
const webpush = require('web-push')
const { FAKE_STRIPE_WEBHOOK_SECRET } = require('./fakeStripe.cjs')

/**
 * Nomes declarados nos arquivos `.env*` da raiz, inclusive os comentados do `.env.example`.
 * @param {string} root
 * @returns {string[]}
 */
function readEnvKeys(root) {
	const files = readdirSync(root).filter((name) => /^\.env(\.|$)/.test(name))
	const keys = files.flatMap((name) => {
		const text = readFileSync(join(root, name), 'utf8')
		const declared = [...text.matchAll(/^#?\s*(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/gm)].map(([, key]) => key)
		return [...declared, ...Object.keys(parse(text))]
	})
	return [...new Set(keys)]
}

/**
 * @param {{ inherited: NodeJS.ProcessEnv, envKeys: string[], databaseUrl: string, port: number, fakesOrigin: string }} options
 * @returns {Record<string, string>}
 */
function buildDemoEnv({ inherited, envKeys, databaseUrl, port, fakesOrigin }) {
	const appOrigin = `http://localhost:${port}`
	const vapid = webpush.generateVAPIDKeys()

	return {
		...inherited,
		// Vazia, e não ausente: o Next e o Prisma leem o `.env` sozinhos e só respeitam variável que já existe.
		...Object.fromEntries(envKeys.map((key) => [key, ''])),
		NODE_ENV: 'development',
		// Quem trata o Ctrl+C é o app, como no `npm start`: os dois juntos fecham o servidor duas vezes.
		NEXT_MANUAL_SIG_HANDLE: '1',
		ENVIRONMENT: 'dev',
		DATABASE_URL: databaseUrl,
		PORT: String(port),
		SERVER_PORT: String(port),
		APP_BASE_URL: appOrigin,
		TRUSTED_PROXY: 'none',
		JWT_SECRET: randomBytes(48).toString('base64'),
		JWT_TTL_SECONDS: '604800',
		CACHE_LIFETIME_SECONDS: '3600',
		LOG_LEVEL: 'warn',
		TWO_FACTOR_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
		VAPID_PUBLIC_KEY: vapid.publicKey,
		VAPID_PRIVATE_KEY: vapid.privateKey,
		VAPID_SUBJECT: 'mailto:demo@example.test',
		SPACES_ENDPOINT: fakesOrigin,
		SPACES_BUCKET: 'demo',
		SPACES_ACCESS_KEY_ID: 'demo',
		SPACES_SECRET_ACCESS_KEY: 'demo',
		EMAIL_PROVIDER: 'brevo',
		EMAIL_FROM: 'demo@example.test',
		BREVO_API_KEY: 'demo',
		BREVO_API_BASE_URL: fakesOrigin,
		GOOGLE_OAUTH_CLIENT_ID: 'demo',
		GOOGLE_OAUTH_CLIENT_SECRET: 'demo',
		GOOGLE_OAUTH_REDIRECT_URI: `${appOrigin}/api/v1/auth/google/callback`,
		GOOGLE_OAUTH_FAKE_URL: `${fakesOrigin}/google`,
		AI_PROVIDER: 'anthropic,openai',
		ANTHROPIC_API_KEY: 'demo',
		ANTHROPIC_BASE_URL: `${fakesOrigin}/anthropic`,
		STRIPE_SECRET_KEY: 'sk_test_demo',
		STRIPE_WEBHOOK_SECRET: FAKE_STRIPE_WEBHOOK_SECRET,
		STRIPE_FAKE_URL: fakesOrigin,
		OPENAI_API_KEY: 'demo',
		OPENAI_BASE_URL: `${fakesOrigin}/openai/v1`,
	}
}

module.exports = { buildDemoEnv, readEnvKeys }
