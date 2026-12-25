import { expect, test, type Page } from '@playwright/test'
import { E2E_ANALYTICS_ORIGIN } from '../support/env'

/** No lugar do Umami: envia o endereço inteiro ao carregar, como a versão 2 faz. */
const FAKE_TRACKER = `fetch(new URL('/api/send', document.currentScript.src), {
	method: 'POST',
	body: JSON.stringify({ url: location.href, website: document.currentScript.dataset.websiteId }),
})`

async function fakeAnalytics(page: Page): Promise<string[]> {
	const bodies: string[] = []
	await page.route(`${E2E_ANALYTICS_ORIGIN}/**`, (route) => {
		if (route.request().url().endsWith('/script.js')) {
			return route.fulfill({ contentType: 'text/javascript', body: FAKE_TRACKER })
		}
		bodies.push(route.request().postData() ?? '')
		return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' })
	})
	return bodies
}

test('com as métricas ligadas, a CSP deixa o script carregar e enviar', async ({ page }) => {
	const bodies = await fakeAnalytics(page)
	await page.goto('/pt/terms?utm_source=boletim')
	await expect.poll(() => bodies.length).toBe(1)
	expect(bodies[0]).toContain('"website":"e2e-site"')
})

test('o link com token não é medido, e a navegação seguinte é', async ({ page }) => {
	const bodies = await fakeAnalytics(page)
	await page.goto('/pt/reset-password?token=segredo', { waitUntil: 'networkidle' })
	expect(bodies).toEqual([])

	await page.locator('a[href="/pt/login"]').first().click()
	await page.waitForURL('**/pt/login')
	await expect.poll(() => bodies.length).toBe(1)
	expect(bodies[0]).not.toContain('segredo')
})
