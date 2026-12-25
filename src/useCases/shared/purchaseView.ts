import type { PurchaseStatus } from '@/constants/products'
import type { PurchaseRecord } from '@/repositories/Purchase.repository'
import { withholdsDelivery } from '@/services/Billing/disputes'

export type PurchaseView = {
	id: string
	productKey: string
	amountCents: number
	currency: string
	status: PurchaseStatus
	refundedCents: number
	/** Contestada no banco: o produto fica suspenso. */
	disputed: boolean
	createdAt: string
}

export function toPurchaseView(purchase: PurchaseRecord): PurchaseView {
	return {
		id: purchase.id,
		productKey: purchase.productKey,
		amountCents: purchase.amountCents,
		currency: purchase.currency,
		status: purchase.status,
		refundedCents: purchase.refundedCents,
		disputed: withholdsDelivery(purchase.disputeStatus),
		createdAt: purchase.createdAt.toISOString(),
	}
}
