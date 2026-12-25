import Stripe from 'stripe'
import type { StripeConfig } from '@/config/env'
import { ConflictError, IntegrationError, ValidationError } from '@/errors'
import type { BillingEvent, BillingPort, CheckoutInput, PaymentState } from '@/services/Billing/billing.port'
import { withholdsDelivery } from '@/services/Billing/disputes'
import { idOf, refusalOf, StripeClient, throwNotFoundOr } from '@/services/Billing/stripeClient'

/** Stripe Checkout hospedado: o cartão nunca passa pelo app. Guia: docs/operators/billing.md. */
export default class StripeService implements BillingPort {
	private readonly client: StripeClient

	constructor(config?: StripeConfig | null) {
		this.client = new StripeClient(config)
	}

	isEnabled(): boolean {
		return this.client.isEnabled()
	}

	async createCheckout(input: CheckoutInput): Promise<{ id: string; url: string }> {
		const metadata = { purchaseId: input.purchaseId }
		const session = await this.client.call((stripe) =>
			stripe.checkout.sessions.create(
				{
					mode: 'payment',
					line_items: [
						{
							quantity: 1,
							price_data: {
								currency: input.currency,
								unit_amount: input.amountCents,
								product_data: { name: input.productName },
							},
						},
					],
					client_reference_id: input.purchaseId,
					customer_email: input.email,
					metadata,
					// Reembolso e contestação chegam só com o pagamento, sem a sessão.
					payment_intent_data: { metadata },
					locale: input.locale === 'pt' ? 'pt-BR' : (input.locale as 'en' | 'es'),
					success_url: input.successUrl,
					cancel_url: input.cancelUrl,
					expires_at: Math.floor(input.expiresAt.getTime() / 1000),
				},
				{ idempotencyKey: `checkout:${input.purchaseId}` }
			)
		)
		if (!session.url) throw new IntegrationError('Stripe returned a checkout without a page')
		return { id: session.id, url: session.url }
	}

	async readPayment(checkoutSessionId: string): Promise<PaymentState> {
		const session = await this.client
			.call((stripe) =>
				stripe.checkout.sessions.retrieve(checkoutSessionId, { expand: ['payment_intent.latest_charge'] })
			)
			.catch(throwNotFoundOr)
		const intent = session.payment_intent as Stripe.PaymentIntent | null
		const charge = intent?.latest_charge as Stripe.Charge | null | undefined
		return {
			status: paymentStatus(session, intent),
			checkoutUrl: session.status === 'open' ? session.url : null,
			paymentIntentId: intent?.id ?? null,
			refundedCents: intent && charge?.amount_refunded ? await this.readRefundedCents(intent.id) : 0,
			disputeStatus: intent && charge?.disputed ? await this.readDisputeStatus(intent.id) : null,
		}
	}

	async refund(input: { paymentIntentId: string; amountCents: number; idempotencyKey: string }): Promise<void> {
		let status: string | null
		try {
			;({ status } = await this.client.call((stripe) =>
				stripe.refunds.create(
					{ payment_intent: input.paymentIntentId, amount: input.amountCents },
					{ idempotencyKey: `refund:${input.idempotencyKey}` }
				)
			))
		} catch (error: unknown) {
			if (!refusalOf(error)) throw error
			status = 'failed'
		}
		if (status === 'failed') throw new ConflictError('Stripe refused the refund', 'REFUND_REJECTED')
	}

	async parseWebhook(rawBody: string, signature: string): Promise<BillingEvent> {
		const { stripe, config } = this.client.connect()
		let event: Stripe.Event
		try {
			event = await stripe.webhooks.constructEventAsync(rawBody, signature, config.webhookSecret)
		} catch {
			throw new ValidationError('Invalid webhook signature', 'INVALID_SIGNATURE')
		}
		const object = event.data.object as {
			metadata?: Record<string, string> | null
			payment_intent?: string | { id: string } | null
			customer?: string | { id: string } | null
			mode?: string
		}
		const isSubscription = event.type.startsWith('customer.subscription.') || object.mode === 'subscription'
		return {
			id: event.id,
			type: event.type,
			purchaseId: object.metadata?.purchaseId ?? null,
			paymentIntentId: idOf(object.payment_intent),
			subscriberId: isSubscription ? idOf(object.customer) : null,
		}
	}

	async findPurchaseId(paymentIntentId: string): Promise<string | null> {
		const intent = await this.client.call((stripe) => stripe.paymentIntents.retrieve(paymentIntentId))
		return intent.metadata.purchaseId ?? null
	}

	/** O banco pode devolver um reembolso dias depois; o total da cobrança não separa esses. */
	private async readRefundedCents(paymentIntentId: string): Promise<number> {
		const { data } = await this.client.call((stripe) =>
			stripe.refunds.list({ payment_intent: paymentIntentId, limit: 100 })
		)
		return data
			.filter(({ status }) => status !== 'failed' && status !== 'canceled')
			.reduce((total, { amount }) => total + amount, 0)
	}

	/** Pode haver mais de uma: a que segura o dinheiro vale antes da mais recente. */
	private async readDisputeStatus(paymentIntentId: string): Promise<string | null> {
		const { data } = await this.client.call((stripe) =>
			stripe.disputes.list({ payment_intent: paymentIntentId, limit: 100 })
		)
		const newestFirst = data.sort((a, b) => b.created - a.created)
		return (newestFirst.find(({ status }) => withholdsDelivery(status)) ?? newestFirst[0])?.status ?? null
	}
}

function paymentStatus(session: Stripe.Checkout.Session, intent: Stripe.PaymentIntent | null): PaymentState['status'] {
	if (session.payment_status !== 'unpaid') return 'paid'
	if (session.status === 'expired') return 'expired'
	if (session.status === 'open') return 'pending'
	// Pix e boleto: a página terminou, e o dinheiro ainda pode chegar ou não.
	const failed = intent?.status === 'requires_payment_method' || intent?.status === 'canceled'
	return failed ? 'failed' : 'awaiting_payment'
}

let sharedBillingService: BillingPort | undefined

export function getBillingService(): BillingPort {
	sharedBillingService ??= new StripeService()
	return sharedBillingService
}
