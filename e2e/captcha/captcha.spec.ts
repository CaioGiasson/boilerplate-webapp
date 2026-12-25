import { expect, test, type Page } from '@playwright/test'
import { messagesByLocale } from '../../src/constants/texts'
import { deleteE2eUsers, disconnectDb } from '../support/db'
import { json, newUser } from '../support/api'
import { E2E_CAPTCHA_BASE_URL } from '../support/env'

const t = messagesByLocale.pt
const TURNSTILE = 'https://challenges.cloudflare.com'

/** No lugar do script da Cloudflare: entrega um token novo a cada desafio, e mostra um iframe da mesma origem. */
const FAKE_WIDGET = `(() => {
	let count = 0
	const widgets = {}
	const issue = (id) => setTimeout(() => widgets[id]?.callback('ok:' + widgets[id].action + ':' + Date.now() + ++count), 20)
	window.turnstile = {
		render(container, options) {
			const id = 'w' + ++count
			widgets[id] = options
			const frame = document.createElement('iframe')
			frame.src = '${TURNSTILE}/widget'
			container.append(frame)
			issue(id)
			return id
		},
		reset: issue,
		remove(id) { delete widgets[id] },
	}
})()`

async function fakeTurnstile(page: Page): Promise<string[]> {
	const violations: string[] = []
	await page.exposeFunction('reportCspViolation', (violation: string) => violations.push(violation))
	await page.addInitScript(() => {
		document.addEventListener('securitypolicyviolation', (event) => {
			const report = (window as unknown as { reportCspViolation: (violation: string) => void }).reportCspViolation
			report(`${event.violatedDirective} ${event.blockedURI}`)
		})
	})
	await page.route(`${TURNSTILE}/**`, (route) =>
		route.request().resourceType() === 'script'
			? route.fulfill({ contentType: 'text/javascript', body: FAKE_WIDGET })
			: route.fulfill({ contentType: 'text/html', body: 'widget' })
	)
	return violations
}

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('cadastro, senha errada, login e recuperação passam com o captcha, sem violar a CSP', async ({ page }) => {
	const violations = await fakeTurnstile(page)
	const user = newUser()
	await page.setExtraHTTPHeaders({ 'x-forwarded-for': user.ip })

	await page.goto('/pt/register')
	await page.getByLabel(t.auth.nickname).fill(user.nickname)
	await page.getByLabel(t.auth.email).fill(user.email)
	await page.getByTestId('register-birth-date').fill(user.birthDate)
	await page.getByLabel(t.auth.password, { exact: true }).fill(user.password)
	await page.getByLabel(t.auth.passwordConfirmation).fill(user.password)
	await page.getByTestId('accept-terms').check()
	await page.getByTestId('accept-privacy').check()
	await page.getByRole('button', { name: t.auth.submitRegister, exact: true }).click()
	await page.waitForURL('**/pt')
	await page.context().clearCookies()

	await page.goto('/pt/login')
	await expect(page.frameLocator('[data-testid=captcha] iframe').getByText('widget')).toBeVisible()
	await page.getByLabel(t.auth.identifier).fill(user.email)
	const password = page.getByLabel(t.auth.password, { exact: true })
	const submit = page.getByRole('button', { name: t.auth.submitLogin, exact: true })
	await password.fill('Senha#Errada123')
	await submit.click()
	await expect(page.getByTestId('login-feedback')).toHaveText(t.auth.invalidCredentials)
	// O token da primeira tentativa já foi gasto: a segunda só passa com um novo.
	await password.fill(user.password)
	await submit.click()
	await page.waitForURL('**/pt')
	await page.context().clearCookies()

	await page.goto('/pt/forgot-password')
	await page.getByTestId('forgot-password-email').fill(user.email)
	await page.getByTestId('forgot-password-submit').click()
	await expect(page.getByTestId('forgot-password-feedback')).toHaveText(t.auth.forgotPasswordSuccess)
	expect(violations).toEqual([])
})

test('com o script bloqueado, a tela explica em vez de travar', async ({ page }) => {
	await page.route(`${TURNSTILE}/**`, (route) => route.abort())
	await page.goto('/pt/login')
	await page.getByLabel(t.auth.identifier).fill('ninguem@example.test')
	await page.getByLabel(t.auth.password, { exact: true }).fill('Senha#E2e12345')
	await page.getByRole('button', { name: t.auth.submitLogin, exact: true }).click()
	await expect(page.getByTestId('login-feedback')).toHaveText(t.auth.captchaFailed)
})

test('a API recusa token ausente, inválido, repetido ou de outro formulário', async ({ request }) => {
	const user = newUser()
	const forgot = (captchaToken?: string) =>
		request.post('/api/v1/auth/password/forgot', {
			headers: { Origin: E2E_CAPTCHA_BASE_URL, 'x-forwarded-for': newUser().ip },
			data: { email: user.email, captchaToken },
		})
	const valid = `ok:account-recovery:${user.nickname}`

	for (const token of [undefined, 'invalido', `ok:login:${user.nickname}`]) {
		const response = await forgot(token)
		expect(response.status()).toBe(400)
		expect(await json(response)).toMatchObject({ success: false, code: 'CAPTCHA_FAILED' })
	}
	expect((await forgot(valid)).status()).toBe(200)
	expect((await forgot(valid)).status()).toBe(400)

	const headers = { Origin: E2E_CAPTCHA_BASE_URL, 'x-forwarded-for': user.ip }
	const login = await request.post('/api/v1/auth/login', {
		headers,
		data: { identifier: user.email, password: user.password },
	})
	expect(await json(login)).toMatchObject({ code: 'CAPTCHA_FAILED' })
	const register = await request.post('/api/v1/auth/register', {
		headers,
		data: {
			nickname: user.nickname,
			email: user.email,
			password: user.password,
			passwordConfirmation: user.password,
			birthDate: user.birthDate,
			acceptedTerms: true,
			acceptedPrivacy: true,
		},
	})
	expect(await json(register)).toMatchObject({ code: 'CAPTCHA_FAILED' })
})
