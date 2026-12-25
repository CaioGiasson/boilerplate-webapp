import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { OPEN_PURCHASE_STATUSES } from '@/constants/products'
import LogManager from '@/managers/Log.manager'
import PurchaseRepository from '@/repositories/Purchase.repository'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
const BATCH = 50
const OPEN_RECHECK_MS = 10 * MINUTE_MS
const PAID_RECHECK_MS = DAY_MS
/** Prazo usual para o banco abrir uma contestação. */
const PAID_WINDOW_MS = 120 * DAY_MS

/** Rede de segurança para webhook perdido: confere as compras em aberto e, uma vez por dia, as pagas recentes. */
export default class SweepPurchases extends UseCaseMasterPort<void, { checked: number; failed: number }> {
	constructor(private readonly syncPurchase: SyncPurchase) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(): Promise<void> {}

	async execute(_input: void, { prisma }: Injectables): Promise<{ checked: number; failed: number }> {
		const purchases = new PurchaseRepository(prisma)
		const now = Date.now()
		const open = await purchases.listIdsToCheck({
			statuses: OPEN_PURCHASE_STATUSES,
			checkedBefore: new Date(now - OPEN_RECHECK_MS),
			limit: BATCH,
		})
		const paid = await purchases.listIdsToCheck({
			statuses: ['paid'],
			checkedBefore: new Date(now - PAID_RECHECK_MS),
			paidAfter: new Date(now - PAID_WINDOW_MS),
			limit: BATCH,
		})

		const ids = [...open, ...paid]
		let failed = 0
		for (const purchaseId of ids) {
			try {
				await this.syncPurchase.run({ purchaseId })
			} catch (error: unknown) {
				failed += 1
				LogManager.error('Failed to check purchase', { purchaseId, error: String(error) })
				// Vai para o fim da fila: uma compra com problema não segura as outras.
				await purchases.markChecked(purchaseId)
			}
		}
		return { checked: ids.length - failed, failed }
	}
}
