import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@/errors'
import {
	MODERATED_CONTENT_TYPES,
	REPORT_DETAILS_MAX_LENGTH,
	REPORT_REASONS,
	type ModeratedContentType,
	type ReportReason,
} from '@/constants/moderation'
import ContentReportRepository from '@/repositories/ContentReport.repository'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import UserRepository from '@/repositories/User.repository'
import { assertModerationEnabled, MODERATED_CONTENT } from '@/useCases/shared/moderatedContent'
import { isObjectId } from '@/utils/objectId'

type Input = {
	reporterId: string
	contentType: ModeratedContentType
	contentId: string
	reason: ReportReason
	details?: string
}

type Output = { ok: true }

/**
 * Denúncia de um conteúdo, uma por pessoa. Só abre o caso: quem remove é a administração.
 * Exige e-mail confirmado, para contas descartáveis não encherem a fila.
 */
export default class ReportContent extends UseCaseMasterPort<Input, Output> {
	async validate(input: Input): Promise<void> {
		if (!input.reporterId?.trim()) throw new ValidationError('User id is required')
		if (!MODERATED_CONTENT_TYPES.includes(input.contentType)) throw new ValidationError('contentType is invalid')
		if (!isObjectId(input.contentId)) throw new ValidationError('contentId is invalid')
		if (!REPORT_REASONS.includes(input.reason)) throw new ValidationError('reason is invalid')
		if ((input.details ?? '').length > REPORT_DETAILS_MAX_LENGTH) throw new ValidationError('details is too long')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<Output> {
		await assertModerationEnabled()
		const reporter = await new UserRepository(prisma).findById(input.reporterId)
		if (!reporter?.emailVerifiedAt) {
			throw new ForbiddenError('Confirm your e-mail before reporting', 'EMAIL_NOT_VERIFIED')
		}

		const { contentType, contentId } = input
		const content = await MODERATED_CONTENT[contentType].find(prisma, contentId)
		if (!content) throw new NotFoundError('Content not found')
		if (content.ownerId === reporter.id) throw new ValidationError('You cannot report your own content')

		const cases = new ModerationCaseRepository(prisma)
		const reports = new ContentReportRepository(prisma)
		const found = await cases.findByContent(contentType, contentId)
		if (found && (await reports.existsForReporter(found.id, reporter.id))) {
			throw new ConflictError('Already reported', 'ALREADY_REPORTED')
		}

		const current =
			found ?? (await cases.create({ contentType, contentId, ownerId: content.ownerId, status: 'open' }))
		await reports.create({
			caseId: current.id,
			reporterId: reporter.id,
			reason: input.reason,
			details: input.details?.trim() || undefined,
		})
		// Denúncia nova reabre o que já tinha sido dispensado.
		await cases.countReport(current.id, current.status === 'dismissed' ? 'open' : current.status)
		return { ok: true }
	}
}
