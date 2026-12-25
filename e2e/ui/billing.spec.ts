import { expect, test } from '@playwright/test'
import { messagesByLocale } from '../../src/constants/texts'
import { json, newUser, register } from '../support/api'
import { deleteE2eUsers, disconnectDb, setRole } from '../support/db'

const { billing: t, profile } = messagesByLocale.pt

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('compra com cartão na loja, vê o espaço no perfil, e o admin reembolsa', async ({ page, browser }) => {
	const [buyer, admin] = [newUser(), newUser()]
	expect((await register(page.request, buyer)).status()).toBe(201)

	await page.goto('/pt/profile')
	await page.getByRole('button', { name: profile.statistics }).click()
	await page.getByRole('link', { name: t.getMoreStorage }).click()
	const store = page.getByTestId('store-page')
	const product = t.products.storage_10gb.name
	await store.getByRole('button', { name: t.buyProduct.replace('{product}', product) }).click()
	await expect(page.getByRole('heading', { name: 'Stripe simulada' })).toBeVisible()
	await page.getByRole('button', { name: 'Pagar com cartão' }).click()

	await expect(store.getByRole('status')).toHaveText(t.returnPaid)
	await expect(store.getByRole('listitem').filter({ hasText: t.statuses.paid })).toContainText(product)
	const stats = await json<{ data: { quotaBytes: number } }>(await page.request.get('/api/v1/users/me/stats'))
	expect(stats.data.quotaBytes).toBe(11 * 1024 ** 3)

	const adminContext = await browser.newContext()
	expect((await register(adminContext.request, admin)).status()).toBe(201)
	await setRole(admin.email, 'ADMIN')
	const adminPage = await adminContext.newPage()
	await adminPage.goto('/pt/admin?tab=purchases')
	const row = adminPage.getByRole('row', { name: buyer.nickname })
	await row.getByRole('button', { name: t.refundFor.replace('{nickname}', buyer.nickname) }).click()
	const dialog = adminPage.getByTestId('refund-dialog')
	await expect(dialog.getByRole('spinbutton')).toHaveValue('19.90')
	await dialog.getByRole('button', { name: t.refund, exact: true }).click()
	await expect(dialog).toBeHidden()
	await expect(row).toContainText(t.refunded)
	await adminContext.close()

	await page.goto('/pt/store')
	await expect(store.getByRole('listitem').filter({ hasText: t.refunded })).toBeVisible()
})

test('assina um plano por ano e cancela pelo portal', async ({ page }) => {
	expect((await register(page.request, newUser())).status()).toBe(201)
	await page.goto('/pt/store')
	const plans = page.getByTestId('plans')
	await plans.getByRole('tab', { name: t.intervals.year }).click()
	await plans.getByRole('button', { name: t.subscribePlan.replace('{plan}', t.plans.pro.name) }).click()
	await page.getByRole('button', { name: 'Assinar com cartão' }).click()

	await expect(plans.getByRole('status')).toHaveText(t.subscriptionActive)
	await expect(plans.getByRole('heading', { name: t.plans.pro.name })).toBeVisible()
	await plans.getByRole('button', { name: t.managePlan }).click()
	await page.getByRole('button', { name: 'Cancelar no fim do período' }).click()
	await page.getByRole('link', { name: 'Voltar para o app' }).click()
	await expect(plans).toContainText(t.planEnds.split('{date}')[0])
})
