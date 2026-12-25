import { expect, test, type Page } from '@playwright/test'
import { messagesByLocale } from '../../src/constants/texts'
import { newUser, register } from '../support/api'
import { deleteE2eUsers, disconnectDb, prismaClient } from '../support/db'

const t = messagesByLocale.pt
const HEIGHT = 844

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

/** O Chromium sem tela não tem teclado virtual: encolhe só o `visualViewport`, como o Safari do iPhone faz. */
function setKeyboard(page: Page, pixels: number) {
	return page.evaluate((covered) => {
		const viewport = window.visualViewport as VisualViewport
		Object.defineProperty(viewport, 'height', { value: window.innerHeight - covered, configurable: true })
		viewport.dispatchEvent(new Event('resize'))
	}, pixels)
}

test.describe('celular', () => {
	test.use({ viewport: { width: 390, height: HEIGHT }, hasTouch: true, isMobile: true })

	test('modal é uma folha inferior, sobe com o teclado e devolve o foco ao fechar', async ({ page }) => {
		await page.goto('/pt/ds-components')
		const trigger = page.getByRole('button', { name: 'Open modal' })
		await trigger.tap()
		const modal = page.getByRole('dialog', { name: 'Delete item?' })

		await expect
			.poll(async () => {
				const box = await modal.boundingBox()
				return box && [box.x, box.width, Math.round(box.y + box.height)]
			})
			.toEqual([0, 390, HEIGHT])
		await expect(modal).toHaveAccessibleDescription('This action cannot be undone.')
		expect(await modal.evaluate((element) => element.contains(document.activeElement))).toBe(true)

		// Sobram 200 px, menos que a altura do modal: ele sobe, encolhe e o campo com foco continua à vista.
		const field = modal.getByRole('combobox', { name: 'Reason' })
		await field.focus()
		expect((await modal.boundingBox())?.height).toBeGreaterThan(200)
		await setKeyboard(page, HEIGHT - 200)
		await expect
			.poll(async () => {
				const box = await modal.boundingBox()
				return box && [box.y >= 0, Math.round(box.y + box.height)]
			})
			.toEqual([true, 200])
		await expect(field).toBeInViewport()

		await setKeyboard(page, 0)
		await page.keyboard.press('Escape')
		await expect(modal).toBeHidden()
		await expect(trigger).toBeFocused()
	})

	test('barra de abas não oferece Entrar enquanto não se sabe se há sessão', async ({ page }) => {
		let answer = () => {}
		const answered = new Promise<void>((resolve) => (answer = resolve))
		await page.route('**/api/v1/auth/me', async (route) => {
			await answered
			await route.continue()
		})
		await page.goto('/pt')
		const signIn = page.getByTestId('tab-login')

		await expect(page.getByTestId('mobile-menu-trigger')).toBeVisible()
		await expect(signIn).toHaveCount(0)
		answer()
		await expect(signIn).toBeVisible()
	})

	test('barra de abas leva às páginas, marca a atual e o menu devolve o foco', async ({ page }) => {
		const user = newUser()
		expect((await register(page.request, user)).status()).toBe(201)
		const { id: userId } = await prismaClient().user.findFirstOrThrow({ where: { email: user.email } })
		await prismaClient().notification.create({ data: { userId, type: 'TEST', title: 'Olá', text: 'Texto' } })
		await page.goto('/pt')
		const tabs = page.getByRole('navigation', { name: t.nav.mainNavigation })

		await expect(tabs.getByRole('link', { name: t.nav.home })).toHaveAttribute('aria-current', 'page')
		// O número de não lidas faz parte do nome que o leitor de tela fala.
		await tabs.getByRole('link', { name: `1 ${t.nav.notifications}` }).tap()
		await page.waitForURL('**/pt/notifications')
		await expect(tabs.getByTestId('tab-notifications')).toHaveAttribute('aria-current', 'page')
		await expect(tabs.locator('[aria-current]')).toHaveCount(1)

		const menu = tabs.getByRole('button', { name: t.nav.menu })
		await menu.tap()
		await expect(page.getByRole('dialog', { name: t.nav.menu })).toBeVisible()
		await page.keyboard.press('Escape')
		await expect(menu).toBeFocused()
	})
})

test('computador: modal no centro e sem barra de abas', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 })
	await page.goto('/pt/ds-components')
	await expect(page.getByTestId('mobile-tab-bar')).toBeHidden()

	await page.getByRole('button', { name: 'Open modal' }).click()
	const box = await page.getByRole('dialog').boundingBox()
	expect(box && Math.round(box.x + box.width / 2)).toBe(640)
	expect(box && Math.abs(box.y + box.height / 2 - 400)).toBeLessThanOrEqual(1)
})
