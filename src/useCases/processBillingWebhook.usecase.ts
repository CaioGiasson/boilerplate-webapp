import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { NotFoundError, ValidationError } from '@/errors'
import LogManager from '@/managers/Log.manager'
import PurchaseRepository from '@/repositories/Purchase.repository'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import { getBillingService } from '@/services/Billing/Stripe.service'
import type { BillingEvent, BillingPort } from '@/services/Billing/billing.port'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'
import type SyncSubscription from '@/useCases/syncSubscription.usecase'
import { isObjectId } from '@/utils/objectId'

type Input = { rawBody: string; signature: string }

/**
 * O evento só diz qual compra ou assinatura conferir: o estado é lido da Stripe. Por isso evento repetido, atrasado ou fora de ordem
 * não faz mal. Falha lança, e a Stripe envia de novo por até três dias.
 */
export default class ProcessBillingWebhook extends UseCaseMasterPort<Input, void> {
	constructor(
		private readonly syncPurchase: SyncPurchase,
		private readonly syncSubscription: SyncSubscription,
		private readonly billing: BillingPort = getBillingService()
	) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!this.billing.isEnabled()) throw new NotFoundError('Payments are not configured')
		if (!input.signature) throw new ValidationError('Missing webhook signature', 'INVALID_SIGNATURE')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<void> {
		const event = await this.billing.parseWebhook(input.rawBody, input.signature)
		if (event.subscriberId) {
			const userId = await new SubscriptionRepository(prisma).findUserIdByCustomer(event.subscriberId)
			if (!userId) return this.ignore(event)
			await this.syncSubscription.run({ userId })
			return
		}
		const purchases = new PurchaseRepository(prisma)
		const purchaseId = await this.findPurchaseId(event, purchases)
		if (!purchaseId || !isObjectId(purchaseId) || !(await purchases.findById(purchaseId))) {
			return this.ignore(event)
		}
		await this.syncPurchase.run({ purchaseId })
	}

	/** A conta da Stripe pode receber pagamentos de outros sistemas. */
	private ignore({ id, type }: BillingEvent): void {
		LogManager.info('Billing event ignored', { eventId: id, type })
	}

	private async findPurchaseId(event: BillingEvent, purchases: PurchaseRepository): Promise<string | null> {
		if (event.purchaseId || !event.paymentIntentId) return event.purchaseId
		return (
			(await purchases.findIdByPaymentIntent(event.paymentIntentId)) ??
			this.billing.findPurchaseId(event.paymentIntentId)
		)
	}
}
