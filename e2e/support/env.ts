import { randomBytes } from 'node:crypto'
import { config as loadEnv } from 'dotenv'
import { resolve } from 'node:path'

loadEnv({ path: resolve(__dirname, '../../.env') })

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100)
/** Vai também como `APP_BASE_URL` do servidor: a checagem de CSRF compara as duas com o `Origin`. */
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`

/** Serviços simulados (`scripts/fake-services.mjs`): caixa de e-mails, imagens, Google, IA e captcha. */
export const E2E_FAKES_PORT = E2E_PORT + 1
export const E2E_FAKES_URL = `http://127.0.0.1:${E2E_FAKES_PORT}`

/** Segundo servidor, com o captcha ligado. */
export const E2E_CAPTCHA_PORT = E2E_PORT + 2
export const E2E_CAPTCHA_BASE_URL = `http://localhost:${E2E_CAPTCHA_PORT}`

/**
 * Banco **separado** do de desenvolvimento: `E2E_DATABASE_URL`, ou o `DATABASE_URL` com o nome do banco trocado
 * por `e2e`. Os testes criam e apagam contas `e2e_*`; nunca aponte para um banco com dados que importam.
 */
export function e2eDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
	if (env.E2E_DATABASE_URL?.trim()) return env.E2E_DATABASE_URL.trim()
	const base = env.DATABASE_URL?.trim()
	if (!base) {
		throw new Error('Defina E2E_DATABASE_URL (ou DATABASE_URL no .env) para rodar os testes E2E.')
	}
	const url = new URL(base)
	url.pathname = '/e2e'
	return url.toString()
}

/** Chave 2FA só desta execução: o servidor dos testes e o teste não precisam compartilhá-la (o TOTP vem da API). */
export const E2E_TWO_FACTOR_KEY = randomBytes(32).toString('base64')

/** Domínio de imagens só do servidor dos testes: o build não o conhece, como na imagem Docker. */
export const E2E_IMAGE_BASE_URL = 'https://imagens.e2e.example'

export const E2E_SWAGGER = { user: 'e2e', password: 'e2e-swagger' }

/** Métricas ligadas só no servidor do projeto `captcha`. O endereço não existe: o teste responde no lugar dele. */
export const E2E_ANALYTICS_ORIGIN = 'https://analytics.example.test'

/** Chave que o app publica em `/<chave>.txt`. */
export const E2E_INDEXNOW_KEY = 'e2e-indexnow-key'
