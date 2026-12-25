import { expect, test, type Page } from '@playwright/test'
import { E2E_ANALYTICS_ORIGIN } from '../support/env'

/**
 * No lugar do Umami, com o pior de cada versão: sem `data-auto-track="false"`, envia o endereço e o referrer inteiros ao
 * carregar e a cada navegação.
 */
const FAKE_TRACKER = `(() => {
	const { websiteId, autoTrack } = document.currentScript.dataset
	const endpoint = new URL('/api/send', document.currentScript.src)
	const payload = () => ({ website: websiteId, url: location.href, referrer: document.referrer })
	const send = (body) => fetch(endpoint, { method: 'POST', body: JSON.stringify(body) })
	window.umami = { track: (build) => send(build(payload())) }
	if (autoTrack === 'false') return
	send(payload())
	for (const name of ['pushState', 'replaceState']) {
		const original = history[name]
		history[name] = function (...args) {
			original.apply(this, args)
			send(payload())
		}
	}
})()`

type View = { website: string; url: string; referrer: string }

async function fakeAnalytics(page: Page, scriptReady: Promise<void> = Promise.resolve()): Promise<View[]> {
	const views: View[] = []
	await page.route(`${E2E_ANALYTICS_ORIGIN}/**`, async (route) => {
		if (route.request().url().endsWith('/script.js')) {
			await scriptReady
			return route.fulfill({ contentType: 'text/javascript', body: FAKE_TRACKER })
		}
		views.push(JSON.parse(route.request().postData() ?? '{}') as View)
		return route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, body: '{}' })
	})
	return views
}

test('cada página conta uma vez, só com o caminho, e a CSP deixa enviar', async ({ page }) => {
	const views = await fakeAnalytics(page)
	await page.goto('/pt/reset-password?token=segredo')
	await expect.poll(() => views).toEqual([{ website: 'e2e-site', url: '/pt/reset-password', referrer: '' }])

	await page.locator('a[href="/pt/login"]').first().click()
	await page.waitForURL('**/pt/login')
	await expect.poll(() => views.map(({ url }) => url)).toEqual(['/pt/reset-password', '/pt/login'])

	await page.goBack()
	await expect.poll(() => views.length).toBe(3)
	expect(JSON.stringify(views)).not.toContain('segredo')
})

test('script que chega depois da navegação para um link com token também não o envia', async ({ page }) => {
	let release = () => {}
	const views = await fakeAnalytics(page, new Promise<void>((resolve) => (release = resolve)))
	await page.goto('/pt/reset-password?token=segredo')
	await page.locator('a[href="/pt/login"]').first().click()
	await page.waitForURL('**/pt/login')
	await page.goBack()
	await page.waitForURL('**/reset-password?token=segredo')
	release()
	await expect.poll(() => views).toEqual([{ website: 'e2e-site', url: '/pt/reset-password', referrer: '' }])
})
