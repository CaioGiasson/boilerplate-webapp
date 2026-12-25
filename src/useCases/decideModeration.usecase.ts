import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ConflictError, NotFoundError, ValidationError } from '@/errors'
import type { AuditAction } from '@/constants/audit'
import {
	DECISION_REASON_MAX_LENGTH,
	DECISION_RULES,
	MODERATED_CONTENT_TYPES,
	MODERATION_DECISIONS,
	type ModeratedContentType,
	type ModerationDecisionName,
	type ModerationStatus,
} from '@/constants/moderation'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import UserRepository from '@/repositories/User.repository'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { assertModerationEnabled, MODERATED_CONTENT } from '@/useCases/shared/moderatedContent'
import { notifyModerationDecision } from '@/useCases/shared/notifyModerationDecision'
import { assertAdmin } from '@/utils/adminAccess'
import { isObjectId } from '@/utils/objectId'

type Input = {
	adminId: string
	contentType: ModeratedContentType
	contentId: string
	decision: ModerationDecisionName
	reason: string
	/** `updatedAt` do caso que estava na tela: se ele mudou, a decisão é recusada. Ausente ao banir direto. */
	seenAt?: Date
}

type Output = { status: ModerationStatus }

const AUDIT_ACTION = {
	remove: 'admin.moderation_removed',
	dismiss: 'admin.moderation_dismissed',
	restore: 'admin.moderation_restored',
	uphold: 'admin.moderation_appeal_denied',
} as const satisfies Record<ModerationDecisionName, AuditAction>

/** Decisão da administração sobre um conteúdo, denunciado ou não. O dono é avisado, menos quando ela só dispensa. */
export default class DecideModeration extends UseCaseMasterPort<Input, Output> {
	constructor(
		private readonly createNotification: CreateNotification,
		private readonly emailService: EmailPort = getEmailService()
	) {
		super()
	}

	async validate(input: Input): Promise<void> {
		if (!input.adminId?.trim()) throw new ValidationError('User id is required')
		if (!MODERATED_CONTENT_TYPES.includes(input.contentType)) throw new ValidationError('contentType is invalid')
		if (!isObjectId(input.contentId)) throw new ValidationError('contentId is invalid')
		if (!MODERATION_DECISIONS.includes(input.decision)) throw new ValidationError('decision is invalid')
		const reason = input.reason?.trim()
		if (!reason || reason.length > DECISION_REASON_MAX_LENGTH) {
			throw new ValidationError(`reason is required (max ${DECISION_REASON_MAX_LENGTH} characters)`)
		}
	}

	async execute(input: Input, injectables: Injectables): Promise<Output> {
		const { prisma } = injectables
		await assertModerationEnabled()
		const users = new UserRepository(prisma)
		assertAdmin(await users.findById(input.adminId))

		const { contentType, contentId, decision } = input
		const cases = new ModerationCaseRepository(prisma)
		const found = await cases.findByContent(contentType, contentId)
		const rule = DECISION_RULES[decision]
		const isStale = input.seenAt && found?.updatedAt.getTime() !== input.seenAt.getTime()
		if (isStale || !rule.from.includes(found?.status ?? null)) {
			throw new ConflictError('The case changed. Review it again.', 'CASE_CHANGED')
		}

		// O dono pode ter apagado o conteúdo depois da denúncia: ainda dá para dispensar.
		const content = await MODERATED_CONTENT[contentType].find(prisma, contentId)
		if (!content && decision !== 'dismiss') throw new NotFoundError('Content not found')
		const current =
			found ?? (await cases.create({ contentType, contentId, ownerId: content!.ownerId, status: rule.to }))

		const now = new Date()
		const reason = input.reason.trim()
		await cases.addDecision(current.id, rule.to, { decision, reason, adminId: input.adminId, createdAt: now })
		if (decision === 'remove') await MODERATED_CONTENT[contentType].setRemoved(prisma, contentId, now)
		if (decision === 'restore') await MODERATED_CONTENT[contentType].setRemoved(prisma, contentId, null)
		await new AuditEventRepository(prisma).record({
			action: AUDIT_ACTION[decision],
			actorType: 'admin',
			actorId: input.adminId,
			targetUserId: current.ownerId,
			metadata: { caseId: current.id, contentType },
		})

		const owner = await users.findByIdIncludingDeleted(current.ownerId)
		if (owner && decision !== 'dismiss') {
			notifyModerationDecision(injectables, {
				owner,
				contentType,
				contentId,
				decision,
				reason,
				createNotification: this.createNotification,
				emailService: this.emailService,
			})
		}
		return { status: rule.to }
	}
}
