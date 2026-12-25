import { PaymentNotFoundError } from '@/services/Billing/billing.port'
import StripeSubscriptionsService from '@/services/Billing/StripeSubscriptions.service'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const { startFakeServices } = require('../../scripts/lib/fakeServices.cjs')

const HOUR_MS = 3_600_000

describe('StripeSubscriptionsService contra a Stripe simulada', () => {
	let origin: string
	let close: () => Promise<void>
	let connect: () => StripeSubscriptionsService
	let service: StripeSubscriptionsService

	beforeAll(async () => {
		const fake = await startFakeServices()
		;({ origin, close } = fake)
		connect = () =>
			new StripeSubscriptionsService({ secretKey: 'sk_test_x', webhookSecret: 'x', fakeUrl: fake.origin })
		service = connect()
	})
	beforeEach(() => resetExternalBreakersForTests())
	afterAll(() => close())

	const newCustomer = (userId: string, previousId: string | null = null) =>
		service.createCustomer({ userId, email: `${userId}@example.test`, previousId })

	const checkout = (customerId: string, planKey: 'plus' | 'pro' = 'plus') =>
		service.openCheckout({
			customerId,
			userId: 'u',
			planKey,
			interval: 'month',
			locale: 'pt',
			successUrl: 'http://localhost:1/pt/store?subscription=started',
			cancelUrl: 'http://localhost:1/pt/store',
			expiresAt: new Date(Date.now() + HOUR_MS),
		})

	const act = async (url: string, action: string) =>
		(
			await fetch(url, {
				method: 'POST',
				body: new URLSearchParams({ action, webhook: 'off' }),
				redirect: 'manual',
			})
		).status

	const portal = (customerId: string) =>
		service.openPortal({ customerId, locale: 'pt', returnUrl: 'http://localhost:1/pt/store' })

	it('assina, falha, regulariza e para de renovar', async () => {
		const customerId = await newCustomer('ana')
		await expect(service.read(customerId)).resolves.toMatchObject({ status: null, planKey: null })
		expect(await act(await checkout(customerId), 'subscribe')).toBe(303)

		const active = await service.read(customerId)
		expect(active).toMatchObject({ planKey: 'plus', interval: 'month', status: 'active', endsAt: null })
		expect(active.currentPeriodEnd!.getTime()).toBeGreaterThan(Date.now())

		const page = await portal(customerId)
		await act(page, 'fail_payment')
		await expect(service.read(customerId)).resolves.toMatchObject({ status: 'past_due' })
		await act(page, 'settle')

		await service.stopRenewals(customerId)
		await service.stopRenewals(customerId)
		await expect(service.read(customerId)).resolves.toMatchObject({
			status: 'active',
			endsAt: active.currentPeriodEnd,
		})
		await act(page, 'end')
		await expect(service.read(customerId)).resolves.toMatchObject({ status: 'canceled' })
	})

	it('página nova fecha a anterior, e outra assinatura em dia vale antes da encerrada', async () => {
		const customerId = await newCustomer('bia')
		const first = await checkout(customerId)
		const second = await checkout(customerId)
		expect(await act(first, 'subscribe')).toBe(400)
		await act(second, 'subscribe')
		await act(await portal(customerId), 'end')
		await act(await checkout(customerId, 'pro'), 'subscribe')
		await expect(service.read(customerId)).resolves.toMatchObject({ planKey: 'pro', status: 'active' })
	})

	it('outro processo reaproveita produtos, preços e portal já criados', async () => {
		const customerId = await newCustomer('caio')
		await portal(customerId)
		service = connect()
		await expect(checkout(customerId)).resolves.toContain('/stripe/subscribe/')
		await expect(portal(customerId)).resolves.toContain(customerId)
	})

	it('o mesmo pedido de cliente não cria outro; com um anterior perdido, cria', async () => {
		const id = await newCustomer('duda')
		expect(await newCustomer('duda')).toBe(id)
		expect(await newCustomer('duda', id)).not.toBe(id)
	})

	it('com pagamento atrasado, parar de cobrar encerra na hora, mesmo já cancelada para o fim do período', async () => {
		const customerId = await newCustomer('eva')
		await act(await checkout(customerId), 'subscribe')
		const page = await portal(customerId)
		await act(page, 'cancel')
		await act(page, 'fail_payment')
		await service.stopRenewals(customerId)
		await expect(service.read(customerId)).resolves.toMatchObject({ status: 'canceled' })
	})

	it('cliente apagado no painel fica sem assinatura', async () => {
		const customerId = await newCustomer('gil')
		await act(await checkout(customerId), 'subscribe')
		await fetch(`${origin}/v1/customers/${customerId}`, { method: 'DELETE' })
		await expect(service.read(customerId)).resolves.toMatchObject({ status: null, planKey: null })
		await expect(service.stopRenewals(customerId)).resolves.toBeUndefined()
		await expect(checkout(customerId)).rejects.toBeInstanceOf(PaymentNotFoundError)
	})

	it('cliente que a Stripe não conhece tem erro próprio em todas as chamadas', async () => {
		for (const call of [service.read, service.stopRenewals, checkout, portal]) {
			await expect(call.bind(service)('cus_x')).rejects.toBeInstanceOf(PaymentNotFoundError)
		}
	})
})
