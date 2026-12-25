import type { Prisma } from '@prisma/client'
import { ConcurrentWriteError, RepositoryError } from '@/errors'
import { isActiveSubscription, isPlanKey, OPEN_SUBSCRIPTION_STATUSES, PLANS, type Plan } from '@/constants/plans'
import { isUniqueConstraintError } from '@/repositories/User.helpers'

export type SubscriptionRecord = {
	id: string
	userId: string
	customerId: string
	planKey: string | null
	interval: string | null
	status: string | null
	currentPeriodEnd: Date | null
	endsAt: Date | null
	version: number
	createdAt: Date
}

export type SubscriptionState = Pick<
	SubscriptionRecord,
	'planKey' | 'interval' | 'status' | 'currentPeriodEnd' | 'endsAt'
>

export const NO_SUBSCRIPTION: SubscriptionState = {
	planKey: null,
	interval: null,
	status: null,
	currentPeriodEnd: null,
	endsAt: null,
}

/** De quanto em quanto tempo uma assinatura aberta é conferida. */
export const RECHECK_MS = 24 * 60 * 60 * 1000
const RETRY_MS = 60 * 60 * 1000

export default class SubscriptionRepository {
	constructor(private readonly prisma: Prisma.TransactionClient) {}

	async findByUser(userId: string): Promise<SubscriptionRecord | null> {
		try {
			return await this.prisma.subscription.findUnique({ where: { userId } })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find subscription', error)
		}
	}

	async findUserIdByCustomer(customerId: string): Promise<string | null> {
		try {
			const row = await this.prisma.subscription.findFirst({ where: { customerId }, select: { userId: true } })
			return row?.userId ?? null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find subscription by customer', error)
		}
	}

	/** Os benefícios da pessoa agora, ou `null` sem assinatura em dia. */
	async findActivePlan(userId: string): Promise<Plan | null> {
		const row = await this.findByUser(userId)
		return row?.planKey && isPlanKey(row.planKey) && isActiveSubscription(row.status) ? PLANS[row.planKey] : null
	}

	/** Antes de abrir a página de assinar. Cliente novo na Stripe: o que se sabia do anterior deixa de valer. */
	async saveCheckout(input: { userId: string; customerId: string; newCustomer: boolean }): Promise<void> {
		const { userId, customerId, newCustomer } = input
		const checkoutAt = new Date()
		try {
			await this.prisma.subscription.upsert({
				where: { userId },
				create: { userId, customerId, checkoutAt },
				update: newCustomer
					? { ...NO_SUBSCRIPTION, customerId, checkoutAt, version: { increment: 1 } }
					: { checkoutAt },
			})
		} catch (error: unknown) {
			if (isUniqueConstraintError(error)) throw new ConcurrentWriteError()
			throw new RepositoryError('Failed to save subscription checkout', error)
		}
	}

	/** `false` quando outra conferência gravou depois da leitura desta. */
	async saveState(id: string, version: number, state: SubscriptionState): Promise<boolean> {
		try {
			const { count } = await this.prisma.subscription.updateMany({
				where: { id, version },
				data: { ...state, version: version + 1, checkedAt: new Date() },
			})
			return count === 1
		} catch (error: unknown) {
			throw new RepositoryError('Failed to save subscription', error)
		}
	}

	/** As abertas sem conferência recente e as que passaram há pouco pela página de assinatura. */
	async listUserIdsToCheck(input: {
		openCheckedBefore: Date
		checkoutAfter: Date
		checkoutCheckedBefore: Date
		limit: number
	}): Promise<string[]> {
		try {
			const rows = await this.prisma.subscription.findMany({
				where: {
					OR: [
						{
							status: { in: [...OPEN_SUBSCRIPTION_STATUSES] },
							checkedAt: { lt: input.openCheckedBefore },
						},
						{
							checkoutAt: { gt: input.checkoutAfter },
							checkedAt: { lt: input.checkoutCheckedBefore },
						},
					],
				},
				orderBy: { checkedAt: 'asc' },
				take: input.limit,
				select: { userId: true },
			})
			return rows.map((row) => row.userId)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list subscriptions to check', error)
		}
	}

	/**
	 * Põe na frente da fila da conferência periódica: conta apagada ou banida não pode ser cobrada de novo. A versão muda
	 * para que uma conferência em andamento, que leu a conta ainda no ar, perca a gravação e leia de novo.
	 */
	async requestCheck(userId: string): Promise<void> {
		await this.update(userId, { checkedAt: new Date(0), version: { increment: 1 } })
	}

	/** A conferência falhou: volta à fila em uma hora, sem esperar o dia inteiro. */
	async markChecked(userId: string): Promise<void> {
		await this.update(userId, { checkedAt: new Date(Date.now() - RECHECK_MS + RETRY_MS) })
	}

	private async update(userId: string, data: Prisma.SubscriptionUpdateManyMutationInput): Promise<void> {
		try {
			await this.prisma.subscription.updateMany({ where: { userId }, data })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to update subscription', error)
		}
	}
}
