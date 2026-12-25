import { expect, test } from '@playwright/test'
import { PUBLIC_PAGE_PATHS } from '../../src/constants/publicPages'
import { E2E_BASE_URL, E2E_INDEXNOW_KEY } from '../support/env'

const robotsOf = (html: string) => html.match(/<meta name="robots" content="([^"]*)"/)?.[1]

test.describe('buscadores', () => {
	test('só as páginas públicas entram no índice', async ({ request }) => {
		for (const path of PUBLIC_PAGE_PATHS) {
			const response = await request.get(`/pt${path}`)
			const html = await response.text()
			expect(robotsOf(html), path).toBe('index, follow')
			expect(html).toContain(`<link rel="canonical" href="${E2E_BASE_URL}/pt${path}"/>`)
			expect(html).toContain(`hrefLang="x-default" href="${E2E_BASE_URL}${path}`)
			// Uma fonte só para as alternativas de idioma: o HTML, com a origem configurada.
			expect(response.headers().link ?? '').not.toContain('hreflang')
		}
		for (const path of ['/profile', '/config', '/admin', '/store', '/appeal', '/reset-password', '/verify-email']) {
			expect(robotsOf(await (await request.get(`/pt${path}`)).text()), path).toBe('noindex, nofollow')
		}
	})

	test('a home leva os dados estruturados, e a CSP não libera script de fora', async ({ request }) => {
		const response = await request.get('/pt')
		const html = await response.text()
		const data = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1]
		expect(JSON.parse(data ?? '{}')['@graph']).toHaveLength(2)
		expect(response.headers()['content-security-policy']).toContain("script-src 'self' 'unsafe-inline';")
	})

	test('a chave do IndexNow sai na raiz, e os outros .txt continuam iguais', async ({ request }) => {
		const key = await request.get(`/${E2E_INDEXNOW_KEY}.txt`)
		expect(await key.text()).toBe(E2E_INDEXNOW_KEY)
		expect((await request.get('/outra-chave.txt')).status()).toBe(404)
		expect(await (await request.get('/robots.txt')).text()).toContain('Sitemap:')
	})
})
