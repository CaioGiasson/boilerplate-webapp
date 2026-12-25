import type { PurchaseStatus } from '@/constants/products'
import { NotFoundError } from '@/errors'

/** O pagamento é de outra conta ou de outro modo (teste ou produção) do provedor. */
export class PaymentNotFoundError extends NotFoundError {
	constructor() {
		super('Payment not found at the provider: another account or mode?', 'PAYMENT_NOT_FOUND')
	}
}

export type CheckoutInput = {
	purchaseId: string
	email: string
	productName: string
	amountCents: number
	currency: string
	locale: string
	successUrl: string
	cancelUrl: string
	expiresAt: Date
}

/** O que o provedor diz agora sobre um pagamento. */
export type PaymentState = {
	status: PurchaseStatus
	/** Página de pagamento, enquanto ela aceita pagamento. */
	checkoutUrl: string | null
	paymentIntentId: string | null
	refundedCents: number
	disputeStatus: string | null
}

export type BillingEvent = {
	id: string
	type: string
	purchaseId: string | null
	paymentIntentId: string | null
	/** Cliente dono da assinatura, quando o evento é de assinatura. */
	subscriberId: string | null
}

/** Provedor de pagamento. Adaptador atual: Stripe. */
export type BillingPort = {
	isEnabled(): boolean
	createCheckout(input: CheckoutInput): Promise<{ id: string; url: string }>
	/** Lança `PaymentNotFoundError` quando o provedor não conhece o pagamento. */
	readPayment(checkoutSessionId: string): Promise<PaymentState>
	/** Lança `ConflictError` quando o provedor recusa o reembolso. */
	refund(input: { paymentIntentId: string; amountCents: number; idempotencyKey: string }): Promise<void>
	/** Lança `ValidationError` quando a assinatura não confere. */
	parseWebhook(rawBody: string, signature: string): Promise<BillingEvent>
	findPurchaseId(paymentIntentId: string): Promise<string | null>
}
