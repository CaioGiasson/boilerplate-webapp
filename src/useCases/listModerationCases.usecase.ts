import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ValidationError } from '@/errors'
import {
	MODERATION_QUEUES,
	type ModeratedContentType,
	type ModerationQueue,
	type ModerationStatus,
} from '@/constants/moderation'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import UserRepository from '@/repositories/User.repository'
import { assertModerationEnabled } from '@/useCases/shared/moderatedContent'
import { assertAdmin } from '@/utils/adminAccess'
import { toPage, type KeysetCursor, type Page, type PageOrder } from '@/utils/pagination'

type Input = {
	callerId: string
	queue: ModerationQueue
	/** Vem de `parsePageQuery` (já decodificado). */
	cursor?: KeysetCursor
	limit: number
	order: PageOrder
}

export type ModerationCaseRow = {
	id: string
	contentType: ModeratedContentType
	status: ModerationStatus
	/** `null` quando a conta não existe mais. */
	ownerNickname: string | null
	reportCount: number
	createdAt: string
}

type Output = Page<ModerationCaseRow>

/** Fila de moderação (só ADMIN). */
export default class ListModerationCases extends UseCaseMasterPort<Input, Output> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.callerId?.trim()) throw new ValidationError('User id is required')
		if (!Object.hasOwn(MODERATION_QUEUES, input.queue)) throw new ValidationError('queue is invalid')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<Output> {
		await assertModerationEnabled()
		const users = new UserRepository(prisma)
		assertAdmin(await users.findById(input.callerId))

		const { rows, pageInfo } = toPage(
			await new ModerationCaseRepository(prisma).listPage({
				statuses: MODERATION_QUEUES[input.queue],
				cursor: input.cursor,
				limit: input.limit + 1,
				order: input.order,
			}),
			input.limit
		)
		const nicknames = await users.findNicknamesByIds([...new Set(rows.map((row) => row.ownerId))])

		return {
			items: rows.map((row) => ({
				id: row.id,
				contentType: row.contentType,
				status: row.status,
				ownerNickname: nicknames.get(row.ownerId) ?? null,
				reportCount: row.reportCount,
				createdAt: row.createdAt.toISOString(),
			})),
			pageInfo,
		}
	}
}
