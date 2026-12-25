import { expect, test } from '@playwright/test'
import { SWAGGER_UI_BASE_URL } from '../../src/config/securityHeaders'
import { E2E_IMAGE_BASE_URL } from '../support/env'

test.describe('cabeçalhos de segurança do servidor construído', () => {
	test('a página leva uma CSP só, com o domínio de imagens lido ao iniciar, e HSTS sem subdomínios', async ({
		request,
	}) => {
		const response = await request.get('/pt')
		const policies = response.headersArray().filter(({ name }) => /^content-security-policy/i.test(name))

		expect(policies).toHaveLength(1)
		expect(policies[0].name.toLowerCase()).toBe('content-security-policy')
		// O build não conhece este domínio: ele só existe no ambiente do servidor.
		expect(policies[0].value).toContain(E2E_IMAGE_BASE_URL)
		expect(response.headers()['strict-transport-security']).toBe('max-age=31536000')
	})

	test('só a página do Swagger libera o CDN da interface', async ({ request }) => {
		const csp = async (path: string) => (await request.get(path)).headers()['content-security-policy']

		expect(await csp('/api/docs')).toContain(SWAGGER_UI_BASE_URL)
		expect(await csp('/api/docs/openapi')).not.toContain(SWAGGER_UI_BASE_URL)
		expect(await csp('/api/ping')).toContain("default-src 'self'")
		expect(await csp('/error.html')).toContain("frame-ancestors 'self'")
	})
})
