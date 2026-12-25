import { expect, test, type Page } from '@playwright/test'
import { messagesByLocale } from '../../src/constants/texts'
import { SWAGGER_UI_BASE_URL } from '../../src/config/securityHeaders'
import { disconnectDb, deleteE2eUsers, markEmailVerified } from '../support/db'
import { register, newUser } from '../support/api'
import { E2E_IMAGE_BASE_URL, E2E_SWAGGER } from '../support/env'

const t = messagesByLocale.pt
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
)

/** O que a CSP bloqueou na página, em qualquer navegação deste teste. */
async function watchViolations(page: Page): Promise<string[]> {
	const violations: string[] = []
	await page.exposeFunction('reportCspViolation', (violation: string) => violations.push(violation))
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			const report = (window as unknown as { reportCspViolation: (violation: string) => void }).reportCspViolation
			report(`${event.violatedDirective} ${event.blockedURI}`)
		})
	})
	return violations
}

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test.describe('CSP em modo de bloqueio', () => {
	test('login, troca de foto e página inicial não violam a política', async ({ page, request }) => {
		const violations = await watchViolations(page)
		const user = newUser()
		expect((await register(request, user)).status()).toBe(201)
		await markEmailVerified(user.email)

		await page.goto('/pt/login')
		await page.getByLabel(t.auth.identifier).fill(user.email)
		await page.getByLabel(t.auth.password, { exact: true }).fill(user.password)
		await page.getByRole('button', { name: t.auth.submitLogin, exact: true }).click()
		await page.waitForURL('**/pt')

		// O armazenamento dos testes é falso: a API responde com a foto no domínio de imagens configurado.
		const photoUrl = `${E2E_IMAGE_BASE_URL}/avatar.png`
		await page.route(`${E2E_IMAGE_BASE_URL}/**`, (route) => route.fulfill({ contentType: 'image/png', body: PNG }))
		await page.route('**/api/v1/users/*/photo', async (route) => {
			const me = await page.request.get('/api/v1/auth/me')
			const { data } = (await me.json()) as { data: { user: object } }
			await route.fulfill({ json: { success: true, data: { user: { ...data.user, photoUrl } } } })
		})

		await page.goto('/pt/profile')
		await page
			.getByTestId('profile-photo-input')
			.setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: PNG })
		await page.getByRole('button', { name: t.profile.cropPhotoConfirm }).click()
		await page.getByRole('button', { name: t.profile.saveProfile }).click()

		const photo = page.getByTestId('profile-page').locator(`img[src="${photoUrl}"]`)
		await expect(photo).toBeVisible()
		expect(await photo.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1)
		expect(violations).toEqual([])
	})

	test('service worker, manifesto e página offline não violam a política', async ({ page, context }) => {
		const violations = await watchViolations(page)
		await page.goto('/pt')
		await page.evaluate(async () => {
			await navigator.serviceWorker.ready
		})
		const manifest = await page.locator('link[rel="manifest"]').getAttribute('href')
		expect(await page.evaluate(async (href) => (await fetch(href!)).status, manifest)).toBe(200)

		await page.reload()
		await context.setOffline(true)
		await page.goto('/pt/terms')
		await expect(page).toHaveTitle(/offline|conex/i)
		await context.setOffline(false)
		expect(violations).toEqual([])
	})

	test('envio direto do navegador ao armazenamento não viola a política', async ({ page }) => {
		const violations = await watchViolations(page)
		expect((await register(page.request, newUser())).status()).toBe(201)
		await page.goto('/pt')

		const status = await page.evaluate(async () => {
			const body = '%PDF-1.7'
			const asked = await fetch('/api/v1/files/uploads', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ mimeType: 'application/pdf', sizeBytes: body.length }),
			})
			const { upload } = (await asked.json()).data
			await fetch(upload.uploadUrl, { method: 'PUT', headers: upload.headers, body })
			return (await fetch(`/api/v1/files/uploads/${upload.fileId}/complete`, { method: 'POST' })).status
		})
		expect(status).toBe(200)
		expect(violations).toEqual([])
	})

	test('origem fora da lista é bloqueada', async ({ page }) => {
		const violations = await watchViolations(page)
		await page.goto('/pt')
		await page.evaluate(() => fetch('https://fora-da-lista.example/').catch(() => undefined))
		await expect.poll(() => violations).toEqual(['connect-src https://fora-da-lista.example/'])
	})
})

test.describe('CSP da página do Swagger', () => {
	test.use({ httpCredentials: { username: E2E_SWAGGER.user, password: E2E_SWAGGER.password } })

	test('carrega a interface do CDN e lê o contrato sem violar a política', async ({ page }) => {
		const violations = await watchViolations(page)
		// Imita o que a interface real faz, sem depender do CDN no teste.
		await page.route(`${SWAGGER_UI_BASE_URL}**`, (route) =>
			route.request().url().endsWith('.css')
				? route.fulfill({ contentType: 'text/css', body: '#swagger-ui { color: rgb(1, 2, 3); }' })
				: route.fulfill({
						contentType: 'text/javascript',
						headers: { 'access-control-allow-origin': '*' },
						body: `window.SwaggerUIBundle = ({ url, dom_id }) => fetch(url).then(async (response) => {
							document.querySelector(dom_id).textContent = (await response.text()).slice(0, 200)
						})`,
					})
		)

		await page.goto('/api/docs')

		await expect(page.locator('#swagger-ui')).toContainText('openapi')
		await expect(page.locator('#swagger-ui')).toHaveCSS('color', 'rgb(1, 2, 3)')
		expect(violations).toEqual([])
	})
})
