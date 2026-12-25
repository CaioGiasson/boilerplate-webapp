import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ValidationError } from '@/errors'
import PurchaseRepository from '@/repositories/Purchase.repository'
import { toPurchaseView, type PurchaseView } from '@/useCases/shared/purchaseView'
import { toPage, type KeysetCursor, type Page, type PageOrder } from '@/utils/pagination'

type Input = { userId: string; cursor?: KeysetCursor; limit: number; order: PageOrder }

/** Compras de quem pediu. */
export default class ListPurchases extends UseCaseMasterPort<Input, Page<PurchaseView>> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<Page<PurchaseView>> {
		const { rows, pageInfo } = toPage(
			await new PurchaseRepository(prisma).listPage({ ...input, limit: input.limit + 1 }),
			input.limit
		)
		return { items: rows.map(toPurchaseView), pageInfo }
	}
}
