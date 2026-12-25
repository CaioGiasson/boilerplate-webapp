import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { CHECKOUT_TTL_MS, OPEN_PURCHASE_STATUSES } from '@/constants/products'
import LogManager from '@/managers/Log.manager'
import PurchaseRepository from '@/repositories/Purchase.repository'
import SubscriptionRepository, { RECHECK_MS } from '@/repositories/Subscription.repository'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'
import type SyncSubscription from '@/useCases/syncSubscription.usecase'

const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS
const BATCH = 50
const OPEN_RECHECK_MS = 10 * MINUTE_MS
/** Prazo usual para o banco abrir uma contestação. */
const PAID_WINDOW_MS = 120 * DAY_MS

type Output = { checked: number; failed: number }

/**
 * Rede de segurança para webhook perdido: confere as compras em aberto, as páginas de assinatura abertas há pouco e, uma
 * vez por dia, as compras pagas recentes e as assinaturas.
 */
export default class SweepBilling extends UseCaseMasterPort<void, Output> {
	constructor(
		private readonly syncPurchase: SyncPurchase,
		private readonly syncSubscription: SyncSubscription
	) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(): Promise<void> {}

	async execute(_input: void, { prisma }: Injectables): Promise<Output> {
		const purchases = new PurchaseRepository(prisma)
		const subscriptions = new SubscriptionRepository(prisma)
		const now = Date.now()
		const recently = new Date(now - OPEN_RECHECK_MS)
		const yesterday = new Date(now - DAY_MS)

		const open = await purchases.listIdsToCheck({
			statuses: OPEN_PURCHASE_STATUSES,
			checkedBefore: recently,
			limit: BATCH,
		})
		const paid = await purchases.listIdsToCheck({
			statuses: ['paid'],
			checkedBefore: yesterday,
			paidAfter: new Date(now - PAID_WINDOW_MS),
			limit: BATCH,
		})
		const subscribers = await subscriptions.listUserIdsToCheck({
			openCheckedBefore: new Date(now - RECHECK_MS),
			// Dobro do prazo da página, para sobrar uma conferência depois do último pagamento possível.
			checkoutAfter: new Date(now - 2 * CHECKOUT_TTL_MS),
			checkoutCheckedBefore: recently,
			limit: BATCH,
		})

		const queues = [
			{
				ids: [...open, ...paid],
				sync: (purchaseId: string) => this.syncPurchase.run({ purchaseId }),
				repository: purchases,
			},
			{
				ids: subscribers,
				sync: (userId: string) => this.syncSubscription.run({ userId }),
				repository: subscriptions,
			},
		]
		const output: Output = { checked: 0, failed: 0 }
		for (const { ids, sync, repository } of queues) {
			for (const id of ids) {
				try {
					await sync(id)
					output.checked += 1
				} catch (error: unknown) {
					output.failed += 1
					LogManager.error('Failed to check payment', { id, error: String(error) })
					// Vai para o fim da fila: uma com problema não segura as outras.
					await repository.markChecked(id)
				}
			}
		}
		return output
	}
}
