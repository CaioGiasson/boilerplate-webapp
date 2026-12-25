import { expect, test, type APIRequestContext } from '@playwright/test'
import { headersFor, json, login, me, newUser, register, type E2eUser } from '../support/api'
import { deleteE2eUsers, disconnectDb, markEmailVerified, prismaClient, setRole } from '../support/db'
import { E2E_FAKES_URL } from '../support/env'

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

const post = (request: APIRequestContext, user: E2eUser, path: string, data: object) =>
	request.post(`/api/v1${path}`, { headers: headersFor(user), data })

const get = (request: APIRequestContext, user: E2eUser, path: string) =>
	request.get(`/api/v1${path}`, { headers: { 'x-forwarded-for': user.ip } })

async function signedUp(
	request: APIRequestContext,
	role: 'USER' | 'ADMIN' = 'USER'
): Promise<E2eUser & { id: string }> {
	const user = newUser()
	expect((await register(request, user)).status()).toBe(201)
	await markEmailVerified(user.email)
	await setRole(user.email, role)
	const { id } = await prismaClient().user.findUniqueOrThrow({ where: { email: user.email } })
	return { ...user, id }
}

test('denúncia → banimento → recurso → liberação, com aviso e auditoria em cada decisão', async ({ playwright }) => {
	const contexts = await Promise.all(
		[1, 2, 3].map(() => playwright.request.newContext({ baseURL: test.info().project.use.baseURL }))
	)
	const [ownerApi, reporterApi, adminApi] = contexts
	const owner = await signedUp(ownerApi)
	const reporter = await signedUp(reporterApi)
	const admin = await signedUp(adminApi, 'ADMIN')
	const target = { contentType: 'account', contentId: owner.id }

	// Duas denúncias iguais ao mesmo tempo: uma entra, a outra é recusada, e o caso conta uma.
	const reports = await Promise.all(
		[1, 2].map(() => post(reporterApi, reporter, '/moderation/reports', { ...target, reason: 'spam' }))
	)
	expect(reports.map((response) => response.status()).sort()).toEqual([201, 409])
	const repeated = reports.find((response) => response.status() === 409)!
	expect(await json(repeated)).toMatchObject({ code: 'ALREADY_REPORTED' })

	type Case = { id: string; status: string; reportCount: number; updatedAt: string }
	const found = await prismaClient().moderationCase.findFirstOrThrow({ where: { ownerId: owner.id } })
	const casePath = `/admin/moderation/cases/${found.id}`
	const readCase = async () => (await json<{ data: Case }>(await get(adminApi, admin, casePath))).data
	expect(await readCase()).toMatchObject({ status: 'open', reportCount: 1 })
	expect((await get(reporterApi, reporter, casePath)).status()).toBe(403)

	const queue = await json<{ data: { items: Case[] } }>(await get(adminApi, admin, '/admin/moderation/cases'))
	expect(queue.data.items.map(({ id }) => id)).toContain(found.id)

	const decide = (decision: string, seenAt?: string) =>
		post(adminApi, admin, '/admin/moderation/decisions', { ...target, decision, reason: 'Divulgou golpe', seenAt })
	expect((await decide('remove', new Date(0).toISOString())).status()).toBe(409)
	expect((await decide('remove', (await readCase()).updatedAt)).status()).toBe(200)

	// A sessão aberta cai, e o login com a senha certa devolve o link do recurso.
	expect((await me(ownerApi, owner)).status()).toBe(401)
	const refused = await login(ownerApi, owner)
	expect(refused.status()).toBe(403)
	const { code, data } = await json<{ code: string; data: { appealToken: string } }>(refused)
	expect(code).toBe('ACCOUNT_BANNED')

	const messagesTo = async (email: string) =>
		(await json<{ to: string[]; text: string }[]>(await ownerApi.get(`${E2E_FAKES_URL}/messages`)))
			.filter(({ to }) => to.includes(email))
			.map(({ text }) => text)
	await expect.poll(async () => (await messagesTo(owner.email)).join()).toContain('/appeal?token=')

	const appealUrl = `/moderation/appeal?token=${data.appealToken}`
	expect(await json(await get(ownerApi, owner, appealUrl))).toMatchObject({
		data: { status: 'removed', reason: 'Divulgou golpe' },
	})
	const appeal = () => post(ownerApi, owner, '/moderation/appeal', { token: data.appealToken, text: 'Fui invadido' })
	expect((await appeal()).status()).toBe(201)
	expect((await appeal()).status()).toBe(409)
	expect(await readCase()).toMatchObject({ status: 'appealed', appealText: 'Fui invadido' })

	expect((await decide('restore')).status()).toBe(200)
	expect((await login(ownerApi, owner)).status()).toBe(200)

	const events = await prismaClient().auditEvent.findMany({
		where: { targetUserId: owner.id },
		orderBy: { createdAt: 'asc' },
	})
	expect(events.map(({ action }) => action)).toEqual([
		'admin.moderation_removed',
		'user.moderation_appealed',
		'admin.moderation_restored',
	])
	await Promise.all(contexts.map((context) => context.dispose()))
})
