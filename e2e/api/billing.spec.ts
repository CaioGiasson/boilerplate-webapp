import { randomUUID } from 'node:crypto'
import { expect, test, type APIRequestContext } from '@playwright/test'
import { PLANS } from '../../src/constants/plans'
import { PRODUCTS } from '../../src/constants/products'
import { headersFor, json, newUser, register, type E2eUser } from '../support/api'
import { deleteE2eUsers, disconnectDb, prismaClient, setRole } from '../support/db'

const { units, amountCents } = PRODUCTS.storage_10gb

type Purchase = { id: string; status: string; refundedCents: number; disputed: boolean }

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

const post = (request: APIRequestContext, user: E2eUser, path: string, data: object = {}) =>
	request.post(`/api/v1${path}`, { headers: headersFor(user), data })

async function signedUp(request: APIRequestContext) {
	const user = newUser()
	expect((await register(request, user)).status()).toBe(201)
	const { id } = await prismaClient().user.findUniqueOrThrow({ where: { email: user.email } })
	return { ...user, id }
}

async function openCheckout(request: APIRequestContext, user: E2eUser) {
	const response = await post(request, user, '/purchases/checkout', { productKey: 'storage_10gb', locale: 'pt' })
	expect(response.status()).toBe(201)
	return (await json<{ data: { purchaseId: string; checkoutUrl: string } }>(response)).data
}

/** Aperta um botão da Stripe simulada. Sem `webhook`, ela muda sem avisar o app. */
async function act(request: APIRequestContext, checkoutUrl: string, action: string, webhook: 'on' | 'off' = 'on') {
	const response = await request.post(checkoutUrl, { form: { action, webhook }, maxRedirects: 0 })
	expect(response.status()).toBe(303)
}

const megabytesOf = async (id: string) =>
	(await prismaClient().user.findUniqueOrThrow({ where: { id } })).extraStorageMb ?? 0

test('cartão: o webhook entrega; conferências ao mesmo tempo não repetem; contestação suspende e devolve', async ({
	request,
}) => {
	const user = await signedUp(request)
	const { purchaseId, checkoutUrl } = await openCheckout(request, user)
	expect((await openCheckout(request, user)).checkoutUrl).toBe(checkoutUrl)
	expect(await megabytesOf(user.id)).toBe(0)

	await act(request, checkoutUrl, 'card')
	expect(await megabytesOf(user.id)).toBe(units)

	const refresh = () => post(request, user, `/purchases/${purchaseId}/refresh`)
	const repeated = await Promise.all(Array.from({ length: 5 }, refresh))
	expect(repeated.some((response) => response.ok())).toBe(true)
	expect(await megabytesOf(user.id)).toBe(units)

	await act(request, checkoutUrl, 'dispute')
	expect(await megabytesOf(user.id)).toBe(0)
	await act(request, checkoutUrl, 'dispute_won')
	expect(await megabytesOf(user.id)).toBe(units)
})

test('Pix: espera, e com o aviso perdido a conferência entrega uma vez, mesmo com duas ao mesmo tempo', async ({
	request,
}) => {
	const user = await signedUp(request)
	const { purchaseId, checkoutUrl } = await openCheckout(request, user)
	await act(request, checkoutUrl, 'pix')
	const waiting = await post(request, user, '/purchases/checkout', { productKey: 'storage_10gb' })
	expect(waiting.status()).toBe(409)
	expect(await json(waiting)).toMatchObject({ code: 'PURCHASE_PENDING' })

	await act(request, checkoutUrl, 'pix_paid', 'off')
	expect(await megabytesOf(user.id)).toBe(0)
	await Promise.all([1, 2, 3].map(() => post(request, user, `/purchases/${purchaseId}/refresh`)))
	expect(await megabytesOf(user.id)).toBe(units)

	const list = await request.get('/api/v1/purchases')
	expect((await json<{ data: { items: Purchase[] } }>(list)).data.items).toMatchObject([
		{ id: purchaseId, status: 'paid' },
	])
})

test('reembolso parcial: só admin, uma vez por pedido, e recolhe em proporção', async ({ request, playwright }) => {
	const buyer = await signedUp(request)
	const { purchaseId, checkoutUrl } = await openCheckout(request, buyer)
	await act(request, checkoutUrl, 'card')

	const adminApi = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL })
	const admin = await signedUp(adminApi)
	const body = { amountCents: amountCents / 2, seenRefundedCents: 0, requestId: randomUUID() }
	const path = `/admin/purchases/${purchaseId}/refund`
	expect((await post(request, buyer, path, body)).status()).toBe(403)
	expect((await adminApi.get('/api/v1/admin/purchases')).status()).toBe(403)
	expect((await post(adminApi, admin, `/purchases/${purchaseId}/refresh`)).status()).toBe(404)

	await setRole(admin.email, 'ADMIN')
	const both = await Promise.all([1, 2].map(() => post(adminApi, admin, path, body)))
	expect(both.some((response) => response.ok())).toBe(true)
	await expect
		.poll(
			async () => (await prismaClient().purchase.findUniqueOrThrow({ where: { id: purchaseId } })).refundedCents
		)
		.toBe(amountCents / 2)
	expect(await megabytesOf(buyer.id)).toBe(units / 2)
	expect((await post(adminApi, admin, path, body)).status()).toBe(409)

	await act(request, checkoutUrl, 'refund_failed')
	expect(await megabytesOf(buyer.id)).toBe(units)
	await expect
		.poll(() => prismaClient().notification.count({ where: { userId: admin.id, type: 'PURCHASE' } }))
		.toBeGreaterThan(0)
	await adminApi.dispose()
})

test('webhook sem assinatura válida é recusado', async ({ request }) => {
	const response = await request.post('/api/v1/webhooks/stripe', {
		headers: { 'stripe-signature': 't=1,v1=00' },
		data: { type: 'checkout.session.completed' },
	})
	expect(response.status()).toBe(400)
	expect(await json(response)).toMatchObject({ code: 'INVALID_SIGNATURE' })
})

test('assinatura: webhook dá o espaço, troca de plano, uma por pessoa, e exclusão da conta para a renovação', async ({
	request,
}) => {
	const user = await signedUp(request)
	const body = { planKey: 'plus', interval: 'month', locale: 'pt' }
	const subscribe = () => post(request, user, '/subscription/checkout', body)
	const quota = async () =>
		(await json<{ data: { quotaBytes: number } }>(await request.get('/api/v1/users/me/stats'))).data.quotaBytes
	const freeBytes = await quota()
	const extraBytes = async () => (await quota()) - freeBytes

	expect((await post(request, user, '/subscription/portal', {})).status()).toBe(404)
	const opened = await subscribe()
	expect(opened.status()).toBe(201)
	const { checkoutUrl } = (await json<{ data: { checkoutUrl: string } }>(opened)).data
	await act(request, checkoutUrl, 'subscribe')
	expect(await extraBytes()).toBe(PLANS.plus.storageMb * 1024 ** 2)
	const again = await subscribe()
	expect(again.status()).toBe(409)
	expect(await json(again)).toMatchObject({ code: 'ALREADY_SUBSCRIBED' })

	const portal = await post(request, user, '/subscription/portal', { locale: 'pt' })
	const { portalUrl } = (await json<{ data: { portalUrl: string } }>(portal)).data
	const page = await (await request.get(portalUrl)).text()
	const proMonthly = /value="(price_\w+)">Trocar para Pro: [\d.]+ BRL\/month/.exec(page)![1]
	await act(request, portalUrl, proMonthly, 'off')
	const refreshed = await post(request, user, '/subscription/refresh')
	expect(await json(refreshed)).toMatchObject({ data: { subscription: { planKey: 'pro', endsAt: null } } })
	expect(await extraBytes()).toBe(PLANS.pro.storageMb * 1024 ** 2)

	const removed = await request.delete('/api/v1/users/me', {
		headers: headersFor(user),
		data: { currentPassword: user.password },
	})
	expect(removed.ok()).toBe(true)
	const row = await prismaClient().subscription.findUniqueOrThrow({ where: { userId: user.id } })
	expect(row.checkedAt.getTime()).toBe(0)

	// A troca para um plano mais barato fica marcada para o fim do período, e o aviso dela já encontra a conta excluída.
	const plusMonthly = /value="(price_\w+)">Trocar para Plus: [\d.]+ BRL\/month/.exec(
		await (await request.get(portalUrl)).text()
	)![1]
	await act(request, portalUrl, plusMonthly)
	const stopped = await prismaClient().subscription.findUniqueOrThrow({ where: { userId: user.id } })
	expect(stopped).toMatchObject({ planKey: 'pro', status: 'active' })
	expect(stopped.endsAt).toBeInstanceOf(Date)
})
