import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { NotFoundError, ValidationError } from '@/errors'
import type { ModerationDecisionName } from '@/constants/moderation'
import ContentReportRepository from '@/repositories/ContentReport.repository'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import UserRepository from '@/repositories/User.repository'
import type { ModerationCaseRow } from '@/useCases/listModerationCases.usecase'
import { assertModerationEnabled, MODERATED_CONTENT } from '@/useCases/shared/moderatedContent'
import { assertAdmin } from '@/utils/adminAccess'
import { isObjectId } from '@/utils/objectId'

/** O total está em `reportCount`; as mais antigas ficam só no banco. */
const REPORTS_SHOWN = 50

type Input = { callerId: string; caseId: string }

export type ModerationCaseDetail = ModerationCaseRow & {
	contentId: string
	/** `null` quando o conteúdo foi apagado. */
	label: string | null
	/** Devolva em `seenAt` ao decidir. */
	updatedAt: string
	appealText: string | null
	appealedAt: string | null
	reports: Array<{
		id: string
		reason: string
		details: string | null
		reporterNickname: string | null
		createdAt: string
	}>
	decisions: Array<{
		decision: ModerationDecisionName
		reason: string
		adminNickname: string | null
		createdAt: string
	}>
}

/** Caso com as denúncias, o recurso e o histórico de decisões (só ADMIN). */
export default class GetModerationCase extends UseCaseMasterPort<Input, ModerationCaseDetail> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.callerId?.trim()) throw new ValidationError('User id is required')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<ModerationCaseDetail> {
		await assertModerationEnabled()
		const users = new UserRepository(prisma)
		assertAdmin(await users.findById(input.callerId))

		const found = isObjectId(input.caseId)
			? await new ModerationCaseRepository(prisma).findById(input.caseId)
			: null
		if (!found) throw new NotFoundError('Case not found')

		const content = await MODERATED_CONTENT[found.contentType].find(prisma, found.contentId)
		const reports = await new ContentReportRepository(prisma).listByCase(found.id, REPORTS_SHOWN)
		const nicknames = await users.findNicknamesByIds([
			...new Set([
				found.ownerId,
				...reports.map((report) => report.reporterId),
				...found.decisions.map((decision) => decision.adminId),
			]),
		])

		return {
			id: found.id,
			contentType: found.contentType,
			contentId: found.contentId,
			label: content?.label ?? null,
			status: found.status,
			ownerNickname: nicknames.get(found.ownerId) ?? null,
			reportCount: found.reportCount,
			createdAt: found.createdAt.toISOString(),
			updatedAt: found.updatedAt.toISOString(),
			appealText: found.appealText,
			appealedAt: found.appealedAt?.toISOString() ?? null,
			reports: reports.map((report) => ({
				id: report.id,
				reason: report.reason,
				details: report.details,
				reporterNickname: nicknames.get(report.reporterId) ?? null,
				createdAt: report.createdAt.toISOString(),
			})),
			decisions: found.decisions.map((item) => ({
				decision: item.decision,
				reason: item.reason,
				adminNickname: nicknames.get(item.adminId) ?? null,
				createdAt: item.createdAt.toISOString(),
			})),
		}
	}
}
