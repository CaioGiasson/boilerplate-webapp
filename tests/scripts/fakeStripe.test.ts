import { createHmac } from 'node:crypto'
import { PaymentNotFoundError } from '@/services/Billing/billing.port'
import StripeService from '@/services/Billing/Stripe.service'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const { startFakeServices } = require('../../scripts/lib/fakeServices.cjs')

const PURCHASE_ID = 'a'.repeat(24)
const WEBHOOK_SECRET = 'whsec_x'

describe('StripeService contra a Stripe simulada', () => {
	let origin: string
	let close: () => Promise<void>
	let stripe: StripeService

	beforeAll(async () => {
		;({ origin, close } = await startFakeServices())
		stripe = new StripeService({ secretKey: 'sk_test_x', webhookSecret: WEBHOOK_SECRET, fakeUrl: origin })
	})

	beforeEach(() => {
		resetExternalBreakersForTests()
		// O aviso do reembolso vai para um app que não existe aqui.
		jest.spyOn(console, 'error').mockImplementation(() => undefined)
	})
	afterAll(() => close())

	const checkout = (purchaseId = PURCHASE_ID, ttlMs = 3_600_000) =>
		stripe.createCheckout({
			purchaseId,
			email: 'ana@example.test',
			productName: 'Espaço',
			amountCents: 1990,
			currency: 'brl',
			locale: 'pt',
			successUrl: 'http://localhost:1/pt/store?purchase=x',
			cancelUrl: 'http://localhost:1/pt/store',
			expiresAt: new Date(Date.now() + ttlMs),
		})

	const act = (url: string, action: string) =>
		fetch(url, {
			method: 'POST',
			body: new URLSearchParams({ action, webhook: 'off' }),
			redirect: 'manual',
		}).then(({ status }) => expect(status).toBe(303))

	it('cartão: aberta, paga, reembolsada; reembolso repetido não devolve de novo e o excedente é recusado', async () => {
		const { id, url } = await checkout()
		expect((await checkout()).id).toBe(id)
		await expect(stripe.readPayment(id)).resolves.toEqual({
			status: 'pending',
			checkoutUrl: url,
			paymentIntentId: null,
			refundedCents: 0,
			disputeStatus: null,
		})

		await act(url, 'card')
		const paid = await stripe.readPayment(id)
		expect(paid).toMatchObject({ status: 'paid', checkoutUrl: null, refundedCents: 0 })
		const paymentIntentId = paid.paymentIntentId!
		await expect(stripe.findPurchaseId(paymentIntentId)).resolves.toBe(PURCHASE_ID)

		const refund = (amountCents: number, idempotencyKey: string) =>
			stripe.refund({ paymentIntentId, amountCents, idempotencyKey })
		await refund(990, 'r1')
		await refund(990, 'r1')
		await expect(stripe.readPayment(id)).resolves.toMatchObject({ status: 'paid', refundedCents: 990 })
		await expect(refund(1990, 'r2')).rejects.toMatchObject({ code: 'REFUND_REJECTED', statusCode: 409 })

		await act(url, 'refund_failed')
		await expect(stripe.readPayment(id)).resolves.toMatchObject({ status: 'paid', refundedCents: 0 })
		await refund(1990, 'r3')
		await expect(stripe.readPayment(id)).resolves.toMatchObject({ refundedCents: 1990 })
	})

	it('Pix: espera a confirmação, e a recusa vira falha', async () => {
		const first = await checkout('b'.repeat(24))
		await act(first.url, 'pix')
		await expect(stripe.readPayment(first.id)).resolves.toMatchObject({ status: 'awaiting_payment' })
		await act(first.url, 'pix_failed')
		await expect(stripe.readPayment(first.id)).resolves.toMatchObject({ status: 'failed' })

		const second = await checkout('c'.repeat(24))
		await act(second.url, 'pix')
		await act(second.url, 'pix_paid')
		await expect(stripe.readPayment(second.id)).resolves.toMatchObject({ status: 'paid' })
	})

	it('página vencida e contestação', async () => {
		const expired = await checkout('d'.repeat(24), -1000)
		await expect(stripe.readPayment(expired.id)).resolves.toMatchObject({ status: 'expired', checkoutUrl: null })

		const { id, url } = await checkout('e'.repeat(24))
		await act(url, 'card')
		await act(url, 'dispute')
		await expect(stripe.readPayment(id)).resolves.toMatchObject({ disputeStatus: 'needs_response' })
		await act(url, 'dispute_won')
		await expect(stripe.readPayment(id)).resolves.toMatchObject({ disputeStatus: 'won' })
	})

	it('webhook: só aceita o corpo intacto, assinado com o segredo e recente', async () => {
		const object = { payment_intent: 'pi_1', metadata: { purchaseId: PURCHASE_ID } }
		const body = JSON.stringify({ id: 'evt_1', object: 'event', type: 'charge.refunded', data: { object } })
		const sign = (secret: string, seconds = Math.floor(Date.now() / 1000)) =>
			`t=${seconds},v1=${createHmac('sha256', secret).update(`${seconds}.${body}`).digest('hex')}`

		await expect(stripe.parseWebhook(body, sign(WEBHOOK_SECRET))).resolves.toEqual({
			id: 'evt_1',
			type: 'charge.refunded',
			purchaseId: PURCHASE_ID,
			paymentIntentId: 'pi_1',
			subscriberId: null,
		})
		const refused = { code: 'INVALID_SIGNATURE', statusCode: 400 }
		await expect(stripe.parseWebhook(body, sign('outro'))).rejects.toMatchObject(refused)
		await expect(stripe.parseWebhook(`${body} `, sign(WEBHOOK_SECRET))).rejects.toMatchObject(refused)
		await expect(stripe.parseWebhook(body, sign(WEBHOOK_SECRET, 1))).rejects.toMatchObject(refused)
	})

	it('pagamento que a Stripe não conhece tem erro próprio', async () => {
		await expect(stripe.readPayment('cs_test_x')).rejects.toBeInstanceOf(PaymentNotFoundError)
	})

	it('sem chaves, diz que está desligado', async () => {
		const off = new StripeService(null)
		expect(off.isEnabled()).toBe(false)
		await expect(off.readPayment('x')).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
	})
})
