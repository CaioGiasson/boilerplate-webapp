import type { Prisma } from '@prisma/client'
import { ConflictError, RepositoryError } from '@/errors'
import type { ReportReason } from '@/constants/moderation'
import { isUniqueConstraintError } from '@/repositories/User.helpers'

export type ContentReportRecord = {
	id: string
	caseId: string
	reporterId: string
	reason: string
	details: string | null
	createdAt: Date
}

export default class ContentReportRepository {
	constructor(private readonly prisma: Prisma.TransactionClient) {}

	async existsForReporter(caseId: string, reporterId: string): Promise<boolean> {
		try {
			const row = await this.prisma.contentReport.findUnique({
				where: { caseId_reporterId: { caseId, reporterId } },
				select: { id: true },
			})
			return row !== null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find report', error)
		}
	}

	async create(input: { caseId: string; reporterId: string; reason: ReportReason; details?: string }): Promise<void> {
		try {
			await this.prisma.contentReport.create({ data: { ...input, details: input.details ?? null } })
		} catch (error: unknown) {
			if (isUniqueConstraintError(error)) throw new ConflictError('Already reported', 'ALREADY_REPORTED')
			throw new RepositoryError('Failed to create report', error)
		}
	}

	/** Mais recentes primeiro. */
	async listByCase(caseId: string, limit: number): Promise<ContentReportRecord[]> {
		try {
			return await this.prisma.contentReport.findMany({
				where: { caseId },
				orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
				take: limit,
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list reports', error)
		}
	}

	/** Denúncias que a pessoa fez (exportação LGPD). */
	async listByReporter(reporterId: string): Promise<ContentReportRecord[]> {
		try {
			return await this.prisma.contentReport.findMany({ where: { reporterId }, orderBy: { createdAt: 'desc' } })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list reports for export', error)
		}
	}
}
