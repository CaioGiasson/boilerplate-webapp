import type { Prisma } from '@prisma/client'
import { RepositoryError } from '@/errors'
import { OPEN_PURCHASE_STATUSES, type PurchaseStatus } from '@/constants/products'
import { keysetOrderBy, keysetWhere, type KeysetCursor, type PageOrder } from '@/utils/pagination'

export type PurchaseRecord = {
	id: string
	userId: string
	productKey: string
	units: number
	amountCents: number
	currency: string
	status: PurchaseStatus
	refundedCents: number
	disputeStatus: string | null
	unitsDelivered: number
	checkoutSessionId: string
	paymentIntentId: string | null
	version: number
	checkedAt: Date
	paidAt: Date | null
	createdAt: Date
}

export type PurchaseState = Pick<
	PurchaseRecord,
	'status' | 'refundedCents' | 'disputeStatus' | 'unitsDelivered' | 'paymentIntentId' | 'paidAt'
>

/** `status` só é gravado por este repository, com os valores de `PURCHASE_STATUSES`. */
const toRecord = (row: unknown) => row as PurchaseRecord

export default class PurchaseRepository {
	constructor(private readonly prisma: Prisma.TransactionClient) {}

	async create(
		input: Pick<
			PurchaseRecord,
			'id' | 'userId' | 'productKey' | 'units' | 'amountCents' | 'currency' | 'checkoutSessionId'
		>
	): Promise<PurchaseRecord> {
		try {
			return toRecord(await this.prisma.purchase.create({ data: { ...input, status: 'pending' } }))
		} catch (error: unknown) {
			throw new RepositoryError('Failed to create purchase', error)
		}
	}

	async findById(id: string): Promise<PurchaseRecord | null> {
		try {
			const row = await this.prisma.purchase.findUnique({ where: { id } })
			return row && toRecord(row)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find purchase', error)
		}
	}

	async findIdByPaymentIntent(paymentIntentId: string): Promise<string | null> {
		try {
			const row = await this.prisma.purchase.findFirst({ where: { paymentIntentId }, select: { id: true } })
			return row?.id ?? null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find purchase by payment', error)
		}
	}

	async findLatestOpen(userId: string, productKey: string): Promise<PurchaseRecord | null> {
		try {
			const row = await this.prisma.purchase.findFirst({
				where: { userId, productKey, status: { in: [...OPEN_PURCHASE_STATUSES] } },
				orderBy: { createdAt: 'desc' },
			})
			return row && toRecord(row)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find open purchase', error)
		}
	}

	async listPage(input: {
		userId?: string
		cursor?: KeysetCursor
		limit: number
		order: PageOrder
	}): Promise<PurchaseRecord[]> {
		try {
			const rows = await this.prisma.purchase.findMany({
				where: { ...(input.userId ? { userId: input.userId } : {}), ...keysetWhere(input.cursor, input.order) },
				orderBy: keysetOrderBy(input.order),
				take: input.limit,
			})
			return rows.map(toRecord)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list purchases', error)
		}
	}

	/** Exportação LGPD. */
	async listByUser(userId: string): Promise<PurchaseRecord[]> {
		try {
			const rows = await this.prisma.purchase.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
			return rows.map(toRecord)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list purchases for export', error)
		}
	}

	/** As que estão há mais tempo sem conferência, primeiro. */
	async listIdsToCheck(input: {
		statuses: readonly PurchaseStatus[]
		checkedBefore: Date
		paidAfter?: Date
		limit: number
	}): Promise<string[]> {
		try {
			const rows = await this.prisma.purchase.findMany({
				where: {
					status: { in: [...input.statuses] },
					checkedAt: { lt: input.checkedBefore },
					...(input.paidAfter ? { paidAt: { gt: input.paidAfter } } : {}),
				},
				orderBy: { checkedAt: 'asc' },
				take: input.limit,
				select: { id: true },
			})
			return rows.map((row) => row.id)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list purchases to check', error)
		}
	}

	/** `false` quando outra conferência gravou depois da leitura desta. */
	async saveState(id: string, version: number, state: PurchaseState): Promise<boolean> {
		try {
			const { count } = await this.prisma.purchase.updateMany({
				where: { id, version },
				data: { ...state, version: version + 1, checkedAt: new Date() },
			})
			return count === 1
		} catch (error: unknown) {
			throw new RepositoryError('Failed to save purchase', error)
		}
	}

	async markChecked(id: string): Promise<void> {
		try {
			await this.prisma.purchase.updateMany({ where: { id }, data: { checkedAt: new Date() } })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to update purchase', error)
		}
	}
}
