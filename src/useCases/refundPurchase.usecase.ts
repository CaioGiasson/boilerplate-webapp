import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ConflictError, NotFoundError, ValidationError } from '@/errors'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import PurchaseRepository from '@/repositories/Purchase.repository'
import UserRepository from '@/repositories/User.repository'
import { getBillingService } from '@/services/Billing/Stripe.service'
import type { BillingPort } from '@/services/Billing/billing.port'
import { toPurchaseView, type PurchaseView } from '@/useCases/shared/purchaseView'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'
import { assertAdmin } from '@/utils/adminAccess'
import { isObjectId } from '@/utils/objectId'

type Input = {
	adminId: string
	purchaseId: string
	amountCents: number
	/** O já reembolsado que estava na tela: se mudou, o pedido é recusado. */
	seenRefundedCents: number
	/** Repetir o pedido com o mesmo id não reembolsa de novo. */
	requestId: string
}

/** Reembolso total ou parcial pela administração. A pessoa é avisada pela conferência que vem em seguida. */
export default class RefundPurchase extends UseCaseMasterPort<Input, PurchaseView> {
	constructor(
		private readonly syncPurchase: SyncPurchase,
		private readonly billing: BillingPort = getBillingService()
	) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.adminId?.trim()) throw new ValidationError('User id is required')
		if (!isObjectId(input.purchaseId)) throw new NotFoundError('Purchase not found')
		if (!Number.isInteger(input.amountCents) || input.amountCents < 1) {
			throw new ValidationError('amountCents must be a positive integer')
		}
		if (!input.requestId?.trim()) throw new ValidationError('requestId is required')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<PurchaseView> {
		const { adminId, purchaseId, amountCents } = input
		assertAdmin(await new UserRepository(prisma).findById(adminId))
		if (!(await new PurchaseRepository(prisma).findById(purchaseId))) throw new NotFoundError('Purchase not found')

		const { purchase } = await this.syncPurchase.run({ purchaseId })
		if (purchase.status !== 'paid' || !purchase.paymentIntentId) {
			throw new ConflictError('Only a paid purchase can be refunded', 'PURCHASE_NOT_PAID')
		}
		if (
			purchase.refundedCents !== input.seenRefundedCents ||
			amountCents > purchase.amountCents - purchase.refundedCents
		) {
			throw new ConflictError('The purchase changed. Review it again.', 'PURCHASE_CHANGED')
		}

		await this.billing.refund({
			paymentIntentId: purchase.paymentIntentId,
			amountCents,
			idempotencyKey: input.requestId,
		})
		await new AuditEventRepository(prisma).record({
			action: 'admin.purchase_refunded',
			actorType: 'admin',
			actorId: adminId,
			targetUserId: purchase.userId,
			metadata: { purchaseId, amountCents, currency: purchase.currency },
		})
		return toPurchaseView((await this.syncPurchase.run({ purchaseId })).purchase)
	}
}
