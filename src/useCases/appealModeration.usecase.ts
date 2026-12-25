import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ConflictError, ValidationError } from '@/errors'
import { APPEAL_TEXT_MAX_LENGTH } from '@/constants/moderation'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import { verifyAppealToken } from '@/utils/appealToken'

type Input = { token: string; text: string }

type Output = { ok: true }

/** Recurso do dono contra a remoção em vigor, um por remoção. O link assinado é a credencial. */
export default class AppealModeration extends UseCaseMasterPort<Input, Output> {
	async validate(input: Input): Promise<void> {
		if (!input.token?.trim()) throw new ValidationError('Token is required')
		const text = input.text?.trim()
		if (!text || text.length > APPEAL_TEXT_MAX_LENGTH) {
			throw new ValidationError(`text is required (max ${APPEAL_TEXT_MAX_LENGTH} characters)`)
		}
	}

	async execute(input: Input, { prisma }: Injectables): Promise<Output> {
		const { contentType, contentId } = await verifyAppealToken(input.token)
		const cases = new ModerationCaseRepository(prisma)
		const found = await cases.findByContent(contentType, contentId)
		if (found?.status !== 'removed') throw new ConflictError('There is no decision to appeal', 'APPEAL_CLOSED')

		await cases.addAppeal(found.id, input.text.trim())
		await new AuditEventRepository(prisma).record({
			action: 'user.moderation_appealed',
			actorType: 'user',
			actorId: found.ownerId,
			targetUserId: found.ownerId,
			metadata: { caseId: found.id, contentType },
		})
		return { ok: true }
	}
}
