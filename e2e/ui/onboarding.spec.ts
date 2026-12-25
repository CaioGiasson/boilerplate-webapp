import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import sharp from 'sharp'
import { EMAIL_TEXTS } from '../../src/constants/emailTexts'
import { messagesByLocale } from '../../src/constants/texts'
import {
	deleteE2eUsers,
	disconnectDb,
	linkOtherGoogleAccount,
	makeGoogleOnly,
	markDeleted,
	markEmailVerified,
} from '../support/db'
import { newUser, register } from '../support/api'
import { enableTwoFactor } from '../support/twoFactor'
import { E2E_FAKES_URL } from '../support/env'

const t = messagesByLocale.pt

/** Link do e-mail mais recente que o app mandou para o endereço, com `path` no endereço. */
async function emailedLink(request: APIRequestContext, email: string, path = ''): Promise<string> {
	let link: string | undefined
	await expect
		.poll(async () => {
			const messages = (await (await request.get(`${E2E_FAKES_URL}/messages`)).json()) as {
				to: string[]
				text: string
			}[]
			link = messages
				.filter(({ to }) => to.includes(email))
				.map(({ text }) => text.match(/https?:\/\/\S+/)?.[0])
				.find((url) => url?.includes(path))
			return link
		})
		.toBeTruthy()
	return link!
}

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('cadastro pelo formulário → link do e-mail confirma a conta', async ({ page, request }) => {
	const user = newUser()
	await page.goto('/pt/register')
	await page.getByLabel(t.auth.nickname, { exact: true }).fill(user.nickname)
	await page.getByLabel(t.auth.email, { exact: true }).fill(user.email)
	await page.getByLabel(t.auth.birthDate, { exact: true }).fill(user.birthDate)
	await page.getByLabel(t.auth.password, { exact: true }).fill(user.password)
	await page.getByLabel(t.auth.passwordConfirmation, { exact: true }).fill(user.password)
	await page.getByTestId('accept-terms').check()
	await page.getByTestId('accept-privacy').check()
	await page.getByRole('button', { name: t.auth.submitRegister, exact: true }).click()
	await page.waitForURL('**/pt')

	await page.goto(await emailedLink(request, user.email))
	await expect(page.getByText(t.profile.verifyEmailSuccess).first()).toBeVisible()
})

test('botão do e-mail, na caixa da demo, abre o app funcionando', async ({ page }) => {
	const user = newUser()
	await register(page.request, user)

	await page.goto(E2E_FAKES_URL)
	const mail = page.locator('article').filter({ hasText: user.email })
	const [app] = await Promise.all([
		page.waitForEvent('popup'),
		mail.frameLocator('iframe').getByRole('link', { name: EMAIL_TEXTS.pt.verify.action, exact: true }).click(),
	])
	await expect(app.getByText(t.profile.verifyEmailSuccess).first()).toBeVisible()
})

test('foto de perfil é gravada no armazenamento e volta na tela', async ({ page }) => {
	const user = newUser()
	expect((await register(page.request, user)).status()).toBe(201)
	const photo = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#0af' } })
		.png()
		.toBuffer()

	await page.goto('/pt/profile')
	await page.getByTestId('profile-photo-input').setInputFiles({ name: 'f.png', mimeType: 'image/png', buffer: photo })
	const crop = page.getByRole('dialog')
	const confirmCrop = crop.getByRole('button', { name: t.profile.cropPhotoConfirm })
	await expect(confirmCrop).toBeEnabled()
	expect(await crop.evaluate((element) => element.contains(document.activeElement))).toBe(true)
	// Celular deitado: os botões continuam à vista.
	await page.setViewportSize({ width: 740, height: 300 })
	await expect(confirmCrop).toBeInViewport({ ratio: 1 })
	await page.setViewportSize({ width: 1280, height: 720 })
	await confirmCrop.click()

	const save = page.getByRole('button', { name: t.profile.saveProfile })
	await page.route('**/photo', (route) =>
		route.fulfill({ status: 429, json: { success: false, message: 'Busy', code: 'RATE_LIMITED' } })
	)
	await save.click()
	await expect(page.getByText(t.profile.photoUploadBusy)).toBeVisible()
	await page.unroute('**/photo')
	await save.click()

	const stored = page.getByTestId('profile-page').locator(`img[src^="${E2E_FAKES_URL}/"]`)
	await expect(stored).toBeVisible()
	expect(await stored.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)

	// Foto fora do ar: as iniciais entram no lugar, no perfil e no menu.
	await page.route(`${E2E_FAKES_URL}/**`, (route) => route.abort())
	await page.reload()
	const initials = user.nickname[0].toUpperCase()
	await expect(page.getByTestId('profile-photo-button')).toContainText(initials)
	await expect(page.getByTestId('nav-account')).toContainText(initials)
})

async function signInWithGoogle(page: Page, email: string): Promise<void> {
	// Um IP por tentativa: o limite do login é por IP, e estes testes passariam dele.
	await page.setExtraHTTPHeaders({ 'x-forwarded-for': newUser().ip })
	await page.goto('/pt/login')
	await page.getByText(t.auth.continueWithGoogle).click()
	await page.getByLabel('Outro e-mail').fill(email)
	await page.getByRole('button', { name: 'Continuar', exact: true }).click()
}

test('entrar com Google com e-mail novo leva a concluir o cadastro', async ({ page }) => {
	await signInWithGoogle(page, newUser().email)

	await expect(page.getByRole('heading', { name: t.auth.googleRegisterTitle })).toBeVisible()
})

test('Google na conta com senha: só vincula sozinho com o e-mail confirmado', async ({ page, request }) => {
	const user = newUser()
	await register(request, user)

	await signInWithGoogle(page, user.email)
	await expect(page.getByRole('heading', { name: t.auth.googleLinkTitle })).toBeVisible()

	await markEmailVerified(user.email)
	await signInWithGoogle(page, user.email)
	await expect(page.getByTestId('nav-account')).toBeVisible()
	await expect
		.poll(async () => {
			const messages = (await (await request.get(`${E2E_FAKES_URL}/messages`)).json()) as {
				to: string[]
				subject: string
			}[]
			return messages.find(({ to }) => to.includes(user.email))?.subject
		})
		.toBe(EMAIL_TEXTS.pt.googleLinked.subject)

	await page.goto('/pt/profile')
	await page.getByText(t.profile.activeSessions).click()
	await expect(page.getByTestId('active-session-item').filter({ hasText: t.profile.sessionCurrent })).toContainText(
		/Chrome · \S+/
	)
})

test('desvincular o Google pede a senha, e ele não volta a vincular sozinho', async ({ page, request }) => {
	const user = newUser()
	await register(request, user)
	await markEmailVerified(user.email)
	await signInWithGoogle(page, user.email)
	await expect(page.getByTestId('nav-account')).toBeVisible()

	await page.goto('/pt/profile')
	const section = page.getByTestId('google-accordion')
	await section.getByText(t.profile.googleAccount, { exact: true }).click()
	await section.getByTestId('google-unlink-password').fill('errada')
	await section.getByTestId('google-unlink-submit').click()
	await expect(page.getByText(t.profile.googleUnlinkWrongPassword)).toBeVisible()
	await section.getByTestId('google-unlink-password').fill(user.password)
	await section.getByTestId('google-unlink-submit').click()
	await expect(page.getByText(t.profile.googleUnlinkedToast)).toBeVisible()
	await expect(section).toHaveCount(0)

	await page.context().clearCookies()
	await signInWithGoogle(page, user.email)
	await expect(page.getByRole('heading', { name: t.auth.googleLinkTitle })).toBeVisible()
})

test('outra conta Google com o mesmo e-mail não abre a conta vinculada', async ({ page, request }) => {
	const user = newUser()
	await register(request, user)
	await linkOtherGoogleAccount(user.email)

	await signInWithGoogle(page, user.email)

	await expect(page.getByRole('heading', { name: t.auth.googleLinkTitle })).toBeVisible()
	expect((await page.context().cookies()).filter(({ name }) => name.includes('session'))).toEqual([])
})

test('com 2FA, vincular o Google pede a senha e o segundo fator', async ({ page, request }) => {
	const user = newUser()
	const { recoveryCodes } = await enableTwoFactor(request, user)
	await markEmailVerified(user.email)

	await signInWithGoogle(page, user.email)
	await page.getByTestId('google-link-password').fill(user.password)
	await page.getByTestId('google-link-submit').click()
	await page.getByRole('button', { name: t.auth.twoFactorUseRecovery }).click()
	await page.getByTestId('google-link-second-factor').fill('AAAAA-AAAAA')
	await page.getByTestId('google-link-submit').click()
	await expect(page.getByText(t.auth.twoFactorInvalid)).toBeVisible()

	await page.getByTestId('google-link-second-factor').fill(recoveryCodes[0])
	await page.getByTestId('google-link-submit').click()
	await expect(page.getByTestId('nav-account')).toBeVisible()
})

test('conta sem senha com outra conta Google: cria a senha pelo e-mail e volta a entrar', async ({ page, request }) => {
	const user = newUser()
	await register(request, user)
	await makeGoogleOnly(user.email)

	await signInWithGoogle(page, user.email)
	await expect(page.getByText(t.auth.googlePasswordRequiredMessage)).toBeVisible()
	await page.getByRole('link', { name: t.auth.forgotPasswordLink }).click()
	await page.getByTestId('forgot-password-page').getByLabel(t.auth.email).fill(user.email)
	await page.getByRole('button', { name: t.auth.forgotPasswordSubmit }).click()
	await expect(page.getByText(t.auth.forgotPasswordSuccess).first()).toBeVisible()

	await page.goto(await emailedLink(request, user.email, 'reset-password'))
	const newPassword = 'Outra#Senha456'
	await page.getByLabel(t.auth.newPassword, { exact: true }).fill(newPassword)
	await page.getByLabel(t.auth.newPasswordConfirmation, { exact: true }).fill(newPassword)
	await page.getByRole('button', { name: t.auth.resetPasswordSubmit }).click()
	await expect(page.getByText(t.auth.resetPasswordSuccess).first()).toBeVisible()

	await page.goto('/pt/login')
	await page.getByLabel(t.auth.identifier).fill(user.email)
	await page.getByLabel(t.auth.password, { exact: true }).fill(newPassword)
	await page.getByRole('button', { name: t.auth.submitLogin }).click()
	await expect(page.getByTestId('nav-account')).toBeVisible()
})

test('Google em conta em exclusão e não confirmada volta ao login com senha', async ({ page, request }) => {
	const user = newUser()
	await register(request, user)
	await markDeleted(user.email)

	await signInWithGoogle(page, user.email)

	await expect(page.getByTestId('login-page').getByText(t.auth.googlePasswordRequiredMessage)).toBeVisible()
	expect((await page.context().cookies()).filter(({ name }) => name.includes('session'))).toEqual([])
})
