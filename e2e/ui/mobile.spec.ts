import { expect, test, type Locator, type Page } from '@playwright/test'
import { deleteE2eUsers, disconnectDb, createPaidPurchase, prismaClient, setRole } from '../support/db'
import { newUser, register } from '../support/api'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test.beforeEach(({ page }) =>
	// O aviso de cookies fica por cima do fim da página; o botão dele é igual aos outros.
	page.addInitScript(() => window.localStorage.setItem('app-cookie-notice-dismissed', '1'))
)

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

/** O que falha dentro de `area`. Link no meio de uma frase não conta: a altura dele é a da linha. */
function touchProblems(area: Locator): Promise<string[]> {
	return area.evaluate(async (root) => {
		// Menu e modal abrem com animação, e o pedaço ainda recortado não recebe toque.
		await Promise.all(root.getAnimations().map((animation) => animation.finished))
		/** 44 px, com 1 px de folga de cada lado. */
		const REACH = 21
		const FIELD = 'input:not([type=checkbox], [type=radio], [type=file], [type=range]), textarea, select'
		const name = (element: Element) =>
			`${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40)}`
		const usable = (selector: string) =>
			[...root.querySelectorAll<HTMLElement>(selector)].filter(
				(element) => element.checkVisibility() && !element.matches(':disabled') && !element.closest('.sr-only')
			)

		const zoomed = usable(FIELD).filter((field) => parseFloat(getComputedStyle(field).fontSize) < 16)
		const aloneInLine = (link: Element) => link.parentElement?.textContent?.trim() === link.textContent?.trim()
		const controls = [
			...usable(`${FIELD}, button, [type=checkbox], [role^=menuitem], .touch-target`),
			...usable('a').filter((link) => link.closest('nav') || aloneInLine(link)),
		]
		const small = [...new Set(controls)].filter((control) => {
			const target = control.closest('label') ?? control
			target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
			const box = target.getBoundingClientRect()
			const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
			// Os 8 campos do código não cabem na tela com 44 px de largura cada.
			const width = control.matches('[maxlength="1"]') ? 0 : REACH
			const around = [
				[0, -REACH],
				[0, REACH],
				[-width, 0],
				[width, 0],
			]
			return !around.every(([dx, dy]) => target.contains(document.elementFromPoint(x + dx, y + dy)))
		})
		return [...zoomed.map((field) => `zoom: ${name(field)}`), ...small.map((control) => `toque: ${name(control)}`)]
	})
}

async function expectTouchFriendly(page: Page, path: string, testId: string) {
	await page.goto(`/pt${path}`)
	// Enquanto a página chega em partes, o mesmo trecho pode estar duas vezes no HTML.
	await expect(page.getByTestId(testId)).toHaveCount(1)
	await expect(page.getByTestId(testId)).toBeVisible()
	await page.waitForLoadState('networkidle')
	const main = page.locator('main')
	expect.soft(await touchProblems(main), path || '/').toEqual([])

	await page.setViewportSize({ width: 320, height: 844 })
	const overflow = await main.evaluate((element) => element.scrollWidth - element.clientWidth)
	expect.soft(overflow, `${path || '/'} passa da borda em 320 px`).toBeLessThanOrEqual(0)
	await page.setViewportSize({ width: 390, height: 844 })
}

test('telas públicas e catálogo: campo sem zoom, toque de 44 px e nada fora da tela', async ({ page }) => {
	await expectTouchFriendly(page, '', 'home-page')
	await expectTouchFriendly(page, '/login', 'login-page')
	await expectTouchFriendly(page, '/register', 'register-page')
	await expectTouchFriendly(page, '/forgot-password', 'forgot-password-page')
	await expectTouchFriendly(page, '/appeal?token=x', 'appeal-page')
	await expectTouchFriendly(page, '/ds-components', 'ds-components-page')

	await page.getByRole('button', { name: 'Open modal' }).tap()
	const modal = page.getByRole('dialog')
	await expect(modal).toBeVisible()
	expect(await touchProblems(modal), 'modal').toEqual([])
})

test('telas da conta e do admin: campo sem zoom, toque de 44 px e nada fora da tela', async ({ page }) => {
	const user = newUser()
	expect((await register(page.request, user)).status()).toBe(201)
	await setRole(user.email, 'ADMIN')
	const { id: userId } = await prismaClient().user.findFirstOrThrow({ where: { email: user.email } })
	await prismaClient().notification.create({
		data: { userId, type: 'TEST', title: 'Olá', text: 'Texto', link: '/profile' },
	})
	await createPaidPurchase(userId)

	await expectTouchFriendly(page, '', 'home-page')
	await expectTouchFriendly(page, '/profile', 'profile-page')
	await expectTouchFriendly(page, '/notifications', 'notifications-page')
	await expectTouchFriendly(page, '/config', 'settings-page')
	await expectTouchFriendly(page, '/admin', 'admin-users')
	await expectTouchFriendly(page, '/admin?tab=moderation', 'admin-moderation')
	await expectTouchFriendly(page, '/admin?tab=purchases', 'admin-purchases')
	await expectTouchFriendly(page, '/store', 'store-page')

	expect(await touchProblems(page.getByTestId('mobile-tab-bar')), 'barra de abas').toEqual([])
	await page.getByTestId('mobile-menu-trigger').tap()
	const sidebar = page.getByRole('dialog')
	await expect(sidebar).toBeVisible()
	expect(await touchProblems(sidebar), 'menu lateral').toEqual([])
	await sidebar.getByTestId('nav-account').tap()
	const accountMenu = page.getByTestId('account-menu')
	await expect(accountMenu).toBeVisible()
	expect(await touchProblems(accountMenu), 'menu da conta').toEqual([])
})
