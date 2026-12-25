import type { Prisma } from '@prisma/client'
import { ConcurrentWriteError, RepositoryError } from '@/errors'
import type { ModeratedContentType, ModerationDecisionName, ModerationStatus } from '@/constants/moderation'
import { isUniqueConstraintError } from '@/repositories/User.helpers'
import { keysetOrderBy, keysetWhere, type KeysetCursor, type PageOrder } from '@/utils/pagination'

export type ModerationDecisionRecord = {
	decision: ModerationDecisionName
	reason: string
	adminId: string
	createdAt: Date
}

export type ModerationCaseRecord = {
	id: string
	contentType: ModeratedContentType
	contentId: string
	ownerId: string
	status: ModerationStatus
	reportCount: number
	decisions: ModerationDecisionRecord[]
	appealText: string | null
	appealedAt: Date | null
	createdAt: Date
	updatedAt: Date
}

/** Os textos livres do banco só são gravados por este repository, com os tipos de `src/constants/moderation.ts`. */
const toRecord = (row: unknown) => row as ModerationCaseRecord

export default class ModerationCaseRepository {
	constructor(private readonly prisma: Prisma.TransactionClient) {}

	async findById(id: string): Promise<ModerationCaseRecord | null> {
		try {
			const row = await this.prisma.moderationCase.findUnique({ where: { id } })
			return row && toRecord(row)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find moderation case', error)
		}
	}

	async findByContent(contentType: ModeratedContentType, contentId: string): Promise<ModerationCaseRecord | null> {
		try {
			const row = await this.prisma.moderationCase.findUnique({
				where: { contentType_contentId: { contentType, contentId } },
			})
			return row && toRecord(row)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find moderation case', error)
		}
	}

	async listPage(input: {
		statuses: readonly ModerationStatus[]
		cursor?: KeysetCursor
		limit: number
		order: PageOrder
	}): Promise<ModerationCaseRecord[]> {
		try {
			const rows = await this.prisma.moderationCase.findMany({
				where: { status: { in: [...input.statuses] }, ...keysetWhere(input.cursor, input.order) },
				orderBy: keysetOrderBy(input.order),
				take: input.limit,
			})
			return rows.map(toRecord)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list moderation cases', error)
		}
	}

	/** Casos sobre conteúdo da pessoa (exportação LGPD). */
	async listByOwner(ownerId: string): Promise<ModerationCaseRecord[]> {
		try {
			const rows = await this.prisma.moderationCase.findMany({
				where: { ownerId },
				orderBy: { createdAt: 'desc' },
			})
			return rows.map(toRecord)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list moderation cases for export', error)
		}
	}

	async create(input: {
		contentType: ModeratedContentType
		contentId: string
		ownerId: string
		status: ModerationStatus
	}): Promise<ModerationCaseRecord> {
		try {
			return toRecord(await this.prisma.moderationCase.create({ data: input }))
		} catch (error: unknown) {
			if (isUniqueConstraintError(error)) throw new ConcurrentWriteError()
			throw new RepositoryError('Failed to create moderation case', error)
		}
	}

	async countReport(id: string, status: ModerationStatus): Promise<void> {
		try {
			await this.prisma.moderationCase.update({
				where: { id },
				data: { status, reportCount: { increment: 1 } },
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to count report', error)
		}
	}

	/** Uma remoção nova dá direito a um recurso novo. */
	async addDecision(id: string, status: ModerationStatus, decision: ModerationDecisionRecord): Promise<void> {
		try {
			await this.prisma.moderationCase.update({
				where: { id },
				data: {
					status,
					decisions: { push: decision },
					...(decision.decision === 'remove' ? { appealText: null, appealedAt: null } : {}),
				},
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to save moderation decision', error)
		}
	}

	async addAppeal(id: string, text: string): Promise<void> {
		try {
			await this.prisma.moderationCase.update({
				where: { id },
				data: { status: 'appealed', appealText: text, appealedAt: new Date() },
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to save appeal', error)
		}
	}
}
