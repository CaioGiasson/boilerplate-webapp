import { expect, test } from '@playwright/test'
import { messagesByLocale } from '../../src/constants/texts'

const t = messagesByLocale.pt

test('select dentro do modal recebe o clique, e o modal continua aberto', async ({ page }) => {
	await page.goto('/pt/ds-components')
	await page.getByRole('button', { name: 'Open modal' }).click()
	const modal = page.getByRole('dialog', { name: 'Delete item?' })
	const reason = modal.getByRole('combobox', { name: 'Reason' })

	await reason.click()
	await page.getByRole('option', { name: 'Duplicate' }).click()

	await expect(reason).toHaveText('Duplicate')
	await modal.getByRole('button', { name: 'Cancel' }).click()
	await expect(modal).toBeHidden()
})

test.describe('celular', () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

	test('o menu da conta leva à página, que continua respondendo ao toque', async ({ page }) => {
		// Fora do diálogo existe outro: a barra lateral do desktop, escondida.
		const accountButton = page.getByRole('dialog').getByTestId('nav-account')
		await page.goto('/pt/privacy')
		await page.getByTestId('mobile-menu-trigger').tap()
		await accountButton.tap()
		await page.getByRole('menuitem', { name: t.nav.signIn }).tap()
		await page.waitForURL('**/pt/login')

		await page.getByLabel(t.auth.identifier).tap()
		await expect(page.getByLabel(t.auth.identifier)).toBeFocused()
		await page.getByTestId('mobile-menu-trigger').tap()
		await expect(accountButton).toBeVisible()
	})
})
