import { expect, test } from '@playwright/test'
import { newUser, register } from '../support/api'
import { deleteE2eUsers, disconnectDb } from '../support/db'

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('sessões do perfil: com a API fora mostra o erro uma vez, e abrir de novo tenta outra vez', async ({ page }) => {
	await register(page.request, newUser())
	let calls = 0
	await page.route('**/api/v1/**/sessions', (route) => {
		calls += 1
		return calls === 1 ? route.fulfill({ status: 500, json: {} }) : route.continue()
	})
	await page.goto('/pt/profile')
	const section = page.getByTestId('active-sessions-accordion')
	const toggle = section.getByRole('button', { name: 'Sessões ativas' })

	await toggle.click()
	await expect(section.getByText('Não foi possível carregar.')).toBeVisible()
	await page.waitForTimeout(500)
	expect(calls).toBe(1)

	await toggle.click()
	await toggle.click()
	await expect(section.getByTestId('active-session-item')).toHaveCount(1)
	expect(calls).toBe(2)
})
