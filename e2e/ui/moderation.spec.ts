import { expect, test } from '@playwright/test'
import { messagesByLocale } from '../../src/constants/texts'
import { newUser, register } from '../support/api'
import { deleteE2eUsers, disconnectDb, prismaClient, setRole } from '../support/db'

const { auth, moderation: t } = messagesByLocale.pt

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('admin bane pela lista, a pessoa recorre ao tentar entrar, e o admin nega', async ({ page, browser }) => {
	const [admin, owner] = [newUser(), newUser()]
	const visitor = await browser.newContext()
	expect((await register(visitor.request, owner)).status()).toBe(201)
	await visitor.clearCookies()
	expect((await register(page.request, admin)).status()).toBe(201)
	await setRole(admin.email, 'ADMIN')

	await page.goto('/pt/admin')
	const row = page.getByRole('row', { name: owner.nickname })
	await row.getByRole('button', { name: t.ban }).click()
	const banDialog = page.getByTestId('account-ban-dialog')
	await expect(banDialog.getByRole('button', { name: t.ban })).toBeDisabled()
	await banDialog.getByLabel(t.reasonLabel).fill('Divulgou golpe')
	await banDialog.getByRole('button', { name: t.ban }).click()
	await expect(row.getByText(t.banned)).toBeVisible()

	const theirs = await visitor.newPage()
	await theirs.goto('/pt/login')
	await theirs.getByLabel(auth.identifier).fill(owner.nickname)
	await theirs.getByLabel(auth.password, { exact: true }).fill(owner.password)
	await theirs.getByRole('button', { name: auth.submitLogin, exact: true }).click()
	const appeal = theirs.getByTestId('appeal-page')
	await expect(appeal.getByRole('heading', { level: 1 })).toHaveText(t.appealHeading.account)
	await expect(appeal).toContainText('Divulgou golpe')
	await appeal.getByLabel(t.appealLabel).fill('Fui invadido')
	await appeal.getByRole('button', { name: t.appealSubmit }).click()
	await expect(appeal.getByRole('status')).toHaveText(t.appealSent)

	await page.getByRole('tab', { name: t.tab }).click()
	await page.getByRole('button', { name: t.review.replace('{nickname}', owner.nickname) }).click()
	const dialog = page.getByTestId('moderation-case')
	await expect(dialog).toContainText('Fui invadido')
	await dialog.getByLabel(t.reasonLabel).fill('Sem prova da invasão')
	await dialog.getByRole('button', { name: t.decisions.uphold }).click()
	await expect(dialog).toBeHidden()

	await theirs.reload()
	await expect(appeal).toContainText('Sem prova da invasão')
	await expect(appeal.getByRole('status')).toHaveText(t.appealUpheld)
	const { bannedAt } = await prismaClient().user.findUniqueOrThrow({ where: { email: owner.email } })
	expect(bannedAt).not.toBeNull()
	await visitor.close()
})
