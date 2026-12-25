import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateEnv } from '@/config/env'

const { buildDemoEnv, readEnvKeys } = require('../../scripts/lib/demoEnv.cjs')

const FAKES_ORIGIN = 'http://127.0.0.1:3201'
const DATABASE_URL = 'mongodb://127.0.0.1:5000/demo'

describe('ambiente da demo', () => {
	let root: string

	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), 'demo-env-'))
		copyFileSync(join(__dirname, '../../.env.example'), join(root, '.env.example'))
	})

	afterEach(() => rmSync(root, { recursive: true, force: true }))

	function build(inherited: Record<string, string> = {}): Record<string, string> {
		return buildDemoEnv({
			inherited,
			envKeys: readEnvKeys(root),
			databaseUrl: DATABASE_URL,
			port: 3200,
			fakesOrigin: FAKES_ORIGIN,
		})
	}

	it('nenhum valor do .env nem do terminal chega à demo', () => {
		const secrets = [
			'DATABASE_URL=mongodb://real:vazou@db.example.com/app',
			'export BREVO_API_KEY="vazou"',
			'OPENAI_BASE_URL=https://vazou.example.com',
			"SO_NESTE_PROJETO='vazou'",
		]
		writeFileSync(join(root, '.env'), secrets.join('\n'))
		writeFileSync(join(root, '.env.local'), 'SPACES_PUBLIC_BASE_URL=https://vazou.example.com')

		const env = build({ PATH: '/bin', JWT_ISSUER: 'vazou', DATABASE_URL: 'mongodb://vazou', ENVIRONMENT: 'prod' })

		expect(JSON.stringify(env)).not.toContain('vazou')
		// Vazia, e não ausente: o Next leria o `.env` para preencher a que falta.
		expect(env).toMatchObject({ PATH: '/bin', DATABASE_URL, SO_NESTE_PROJETO: '', SPACES_PUBLIC_BASE_URL: '' })
	})

	it('todo serviço externo aponta para o simulado', () => {
		const env = build()
		for (const key of [
			'SPACES_ENDPOINT',
			'BREVO_API_BASE_URL',
			'GOOGLE_OAUTH_FAKE_URL',
			'ANTHROPIC_BASE_URL',
			'OPENAI_BASE_URL',
			'STRIPE_FAKE_URL',
		]) {
			expect(env[key].startsWith(FAKES_ORIGIN)).toBe(true)
		}
	})

	it('passa na validação de inicialização do app', () => {
		const original = process.env
		process.env = build() as NodeJS.ProcessEnv
		try {
			expect(() => validateEnv()).not.toThrow()
		} finally {
			process.env = original
		}
	})
})
