import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ValidationError } from '@/errors'
import PurchaseRepository from '@/repositories/Purchase.repository'
import UserRepository from '@/repositories/User.repository'
import { toPurchaseView, type PurchaseView } from '@/useCases/shared/purchaseView'
import { assertAdmin } from '@/utils/adminAccess'
import { toPage, type KeysetCursor, type Page, type PageOrder } from '@/utils/pagination'

type Input = { callerId: string; cursor?: KeysetCursor; limit: number; order: PageOrder }

export type AdminPurchaseRow = PurchaseView & {
	/** `null` quando a conta não existe mais. */
	buyerNickname: string | null
	disputeStatus: string | null
	/** Para achar o pagamento no painel da Stripe. */
	paymentIntentId: string | null
}

/** Compras de todo mundo (só ADMIN). */
export default class ListAdminPurchases extends UseCaseMasterPort<Input, Page<AdminPurchaseRow>> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.callerId?.trim()) throw new ValidationError('User id is required')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<Page<AdminPurchaseRow>> {
		const users = new UserRepository(prisma)
		assertAdmin(await users.findById(input.callerId))

		const { cursor, limit, order } = input
		const { rows, pageInfo } = toPage(
			await new PurchaseRepository(prisma).listPage({ cursor, limit: limit + 1, order }),
			limit
		)
		const nicknames = await users.findNicknamesByIds([...new Set(rows.map((row) => row.userId))])
		return {
			items: rows.map((row) => ({
				...toPurchaseView(row),
				buyerNickname: nicknames.get(row.userId) ?? null,
				disputeStatus: row.disputeStatus,
				paymentIntentId: row.paymentIntentId,
			})),
			pageInfo,
		}
	}
}
