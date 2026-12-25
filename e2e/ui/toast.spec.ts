import { expect, test, type Page } from '@playwright/test'

/** Adianta a barra até faltar pouco: ela é o relógio do toast. */
async function leaveMs(page: Page, remaining: number) {
	await page.getByTestId('toast-progress').evaluate((bar, ms) => {
		const [animation] = bar.getAnimations()
		animation.currentTime = Number(animation.effect!.getTiming().duration) - ms
	}, remaining)
}

test('toast de sucesso pausa com o mouse em cima e fecha quando a barra termina', async ({ page }) => {
	await page.goto('/pt/ds-components')
	await page.getByRole('button', { name: 'Show success' }).click()
	const toast = page.getByTestId('toast-success')

	await toast.hover()
	await leaveMs(page, 100)
	await page.waitForTimeout(500)
	await expect(toast).toBeVisible()

	await page.mouse.move(0, 0)
	await expect(toast).toBeHidden()
})

test('com menos animação no sistema, o toast ainda fecha no tempo', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' })
	await page.goto('/pt/ds-components')
	await page.getByRole('button', { name: 'Show success' }).click()
	await expect(page.getByTestId('toast-progress')).toHaveCSS('opacity', '0')

	await page.mouse.move(0, 0)
	await leaveMs(page, 100)
	await expect(page.getByTestId('toast-success')).toBeHidden()
})
