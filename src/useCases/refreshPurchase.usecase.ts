import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { NotFoundError, ValidationError } from '@/errors'
import PurchaseRepository from '@/repositories/Purchase.repository'
import { toPurchaseView, type PurchaseView } from '@/useCases/shared/purchaseView'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'
import { isObjectId } from '@/utils/objectId'

type Input = { userId: string; purchaseId: string }

/** Na volta do pagamento a pessoa não precisa esperar o webhook. */
export default class RefreshPurchase extends UseCaseMasterPort<Input, PurchaseView> {
	constructor(private readonly syncPurchase: SyncPurchase) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
		if (!isObjectId(input.purchaseId)) throw new NotFoundError('Purchase not found')
	}

	async execute({ userId, purchaseId }: Input, { prisma }: Injectables): Promise<PurchaseView> {
		const purchase = await new PurchaseRepository(prisma).findById(purchaseId)
		if (purchase?.userId !== userId) throw new NotFoundError('Purchase not found')
		return toPurchaseView((await this.syncPurchase.run({ purchaseId })).purchase)
	}
}
