import { expect, test } from '@playwright/test'
import { APP_TIME_ZONE } from '../../src/constants/app'
import { messagesByLocale } from '../../src/constants/texts'
import { deleteE2eUsers, disconnectDb } from '../support/db'
import { newUser, register } from '../support/api'

const t = messagesByLocale.pt

test.use({ timezoneId: 'Asia/Tokyo' })

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('a data sai no fuso do app, não no do navegador', async ({ page }) => {
	expect((await register(page.request, newUser())).status()).toBe(201)
	const { data } = await (await page.request.get('/api/v1/users/me/sessions')).json()
	const createdAt = new Intl.DateTimeFormat('pt', {
		dateStyle: 'short',
		timeStyle: 'short',
		timeZone: APP_TIME_ZONE,
	}).format(new Date(data.sessions[0].createdAt))

	await page.goto('/pt/profile')
	await page.getByRole('button', { name: t.profile.activeSessions }).click()

	await expect(page.getByTestId('active-session-item')).toContainText(`${t.profile.sessionCreated}: ${createdAt}`)
})
