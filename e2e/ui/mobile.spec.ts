import { expect, test, type Page } from '@playwright/test'
import { deleteE2eUsers, disconnectDb, prismaClient, setRole } from '../support/db'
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

/** O que falha na tela aberta. Link no meio de uma frase não conta: a altura dele é a da linha. */
function touchProblems(page: Page): Promise<string[]> {
	return page.evaluate(() => {
		/** 44 px, com 1 px de folga de cada lado. */
		const REACH = 21
		const FIELD = 'input:not([type=checkbox], [type=radio], [type=file], [type=range]), textarea, select'
		const name = (element: Element) =>
			`${element.tagName} ${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40)}`
		const usable = (selector: string) =>
			[...document.querySelectorAll<HTMLElement>(selector)].filter(
				(element) => element.checkVisibility() && !element.matches(':disabled') && !element.closest('.sr-only')
			)

		const zoomed = usable(FIELD).filter((field) => parseFloat(getComputedStyle(field).fontSize) < 16)
		const small = usable(`${FIELD}, button, [type=checkbox], nav a, .touch-target`).filter((control) => {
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

async function expectTouchFriendly(page: Page, path: string) {
	await page.goto(`/pt${path}`)
	await page.waitForLoadState('networkidle')
	expect.soft(await touchProblems(page), path || '/').toEqual([])

	await page.setViewportSize({ width: 320, height: 844 })
	const overflow = await page.locator('main').evaluate((main) => main.scrollWidth - main.clientWidth)
	expect.soft(overflow, `${path || '/'} passa da borda em 320 px`).toBeLessThanOrEqual(0)
	await page.setViewportSize({ width: 390, height: 844 })
}

test('telas públicas e catálogo: campo sem zoom, toque de 44 px e nada fora da tela', async ({ page }) => {
	for (const path of ['', '/login', '/register', '/forgot-password', '/ds-components']) {
		await expectTouchFriendly(page, path)
	}
})

test('telas da conta e do admin: campo sem zoom, toque de 44 px e nada fora da tela', async ({ page }) => {
	const user = newUser()
	expect((await register(page.request, user)).status()).toBe(201)
	await setRole(user.email, 'ADMIN')
	const { id: userId } = await prismaClient().user.findFirstOrThrow({ where: { email: user.email } })
	await prismaClient().notification.create({
		data: { userId, type: 'TEST', title: 'Olá', text: 'Texto', link: '/profile' },
	})

	for (const path of ['', '/profile', '/notifications', '/config', '/admin']) {
		await expectTouchFriendly(page, path)
	}
})
