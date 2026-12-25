import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ConcurrentWriteError, NotFoundError, ServiceError, ValidationError } from '@/errors'
import { isProductKey, PRODUCTS } from '@/constants/products'
import PurchaseRepository, { type PurchaseRecord, type PurchaseState } from '@/repositories/Purchase.repository'
import { getBillingService } from '@/services/Billing/Stripe.service'
import type { BillingPort, PaymentState } from '@/services/Billing/billing.port'
import { withholdsDelivery } from '@/services/Billing/disputes'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { notifyPurchaseChange } from '@/useCases/shared/notifyPurchaseChange'
import { PRODUCT_DELIVERY } from '@/useCases/shared/productDelivery'
import { runExternalCallThenTransaction } from '@/utils/workUnitPhases'

const MAX_ATTEMPTS = 3

type Input = { purchaseId: string }

type Output = { purchase: PurchaseRecord; checkoutUrl: string | null }

/**
 * Traz para o banco o que a Stripe diz agora sobre uma compra, e entrega ou recolhe a diferença. Webhook, volta do
 * pagamento, reembolso e tarefa periódica passam por aqui: repetir ou chegar fora de ordem dá no mesmo.
 */
export default class SyncPurchase extends UseCaseMasterPort<Input, Output> {
	constructor(
		private readonly createNotification: CreateNotification,
		private readonly billing: BillingPort = getBillingService(),
		private readonly emailService: EmailPort = getEmailService()
	) {
		super()
	}

	/** A leitura da Stripe fica fora da transação que grava (ADR-007). */
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.purchaseId?.trim()) throw new ValidationError('Purchase id is required')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<Output> {
		for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
			// Nesta ordem: o que a Stripe responde é sempre mais novo que a versão lida.
			const purchase = await new PurchaseRepository(prisma).findById(input.purchaseId)
			if (!purchase) throw new NotFoundError('Purchase not found')

			const result = await runExternalCallThenTransaction({
				externalCall: () => this.billing.readPayment(purchase.checkoutSessionId),
				transactionPhase: (injectables, payment) => this.save(injectables, purchase, payment),
			})
			if (result) return result
		}
		throw new ConcurrentWriteError()
	}

	private async save(
		injectables: Injectables,
		purchase: PurchaseRecord,
		payment: PaymentState
	): Promise<Output | null> {
		const { prisma } = injectables
		const state: PurchaseState = {
			status: payment.status,
			refundedCents: payment.refundedCents,
			disputeStatus: payment.disputeStatus,
			paymentIntentId: payment.paymentIntentId,
			unitsDelivered: unitsDue(purchase, payment),
			paidAt: purchase.paidAt ?? (payment.status === 'paid' ? new Date() : null),
		}
		if (!(await new PurchaseRepository(prisma).saveState(purchase.id, purchase.version, state))) return null

		const delta = state.unitsDelivered - purchase.unitsDelivered
		if (delta !== 0) {
			if (!isProductKey(purchase.productKey)) throw new ServiceError(`Unknown product: ${purchase.productKey}`)
			await PRODUCT_DELIVERY[PRODUCTS[purchase.productKey].delivery](prisma, purchase.userId, delta)
		}
		const updated = { ...purchase, ...state, version: purchase.version + 1 }
		await notifyPurchaseChange(injectables, {
			before: purchase,
			after: updated,
			createNotification: this.createNotification,
			emailService: this.emailService,
		})
		return { purchase: updated, checkoutUrl: payment.checkoutUrl }
	}
}

/** Reembolso parcial recolhe em proporção, arredondando a favor da pessoa. */
export function unitsDue(purchase: PurchaseRecord, payment: PaymentState): number {
	if (payment.status !== 'paid' || withholdsDelivery(payment.disputeStatus)) return 0
	const kept = Math.max(0, purchase.amountCents - payment.refundedCents)
	return Math.ceil((purchase.units * kept) / purchase.amountCents)
}
