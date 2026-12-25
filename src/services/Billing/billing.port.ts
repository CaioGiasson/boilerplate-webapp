import type { PurchaseStatus } from '@/constants/products'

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
}

/** Provedor de pagamento. Adaptador atual: Stripe. */
export type BillingPort = {
	isEnabled(): boolean
	createCheckout(input: CheckoutInput): Promise<{ id: string; url: string }>
	readPayment(checkoutSessionId: string): Promise<PaymentState>
	/** Lança `ConflictError` quando o provedor recusa o reembolso. */
	refund(input: { paymentIntentId: string; amountCents: number; idempotencyKey: string }): Promise<void>
	/** Lança `ValidationError` quando a assinatura não confere. */
	parseWebhook(rawBody: string, signature: string): Promise<BillingEvent>
	findPurchaseId(paymentIntentId: string): Promise<string | null>
}
