import { getAppBaseUrl } from '@/config/env'
import { EMAIL_TEXTS } from '@/constants/emailTexts'
import type { ModeratedContentType, ModerationDecisionName } from '@/constants/moderation'
import type { Injectables } from '@/masterPorts/UseCase.masterport'
import LogManager from '@/managers/Log.manager'
import SettingsManager from '@/managers/Settings.manager'
import type { UserEntity } from '@/repositories/User.repository'
import type { EmailPort } from '@/services/Email/email.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { signAppealToken } from '@/utils/appealToken'
import { buildModerationMail } from '@/utils/emailMessages'

const NOTICES = {
	remove: 'moderationRemoved',
	restore: 'moderationRestored',
	uphold: 'moderationUpheld',
} as const

/**
 * Agenda o aviso ao dono, no sino e por e-mail, para depois do commit. Falha no aviso não desfaz a decisão.
 * Quem foi banido não vê o sino: sem e-mail confirmado, descobre o motivo e o link do recurso ao tentar entrar.
 */
export function notifyModerationDecision(
	injectables: Injectables,
	input: {
		owner: UserEntity
		contentType: ModeratedContentType
		contentId: string
		decision: Exclude<ModerationDecisionName, 'dismiss'>
		reason: string
		createNotification: CreateNotification
		emailService: EmailPort
	}
): void {
	const { owner, contentType, reason, createNotification, emailService } = input
	const notice = NOTICES[input.decision]
	const locale = SettingsManager.locale(owner)
	const texts = EMAIL_TEXTS[locale][notice]

	injectables.afterCommit(async () => {
		const appealToken =
			input.decision === 'remove' ? await signAppealToken(contentType, input.contentId) : undefined
		const results = await Promise.allSettled([
			createNotification.run({
				userId: owner.id,
				type: 'MODERATION',
				title: texts.title[contentType],
				text: `${texts.body[contentType]} ${texts.reason} ${reason}`,
				link: appealToken && `/appeal?token=${appealToken}`,
			}),
			owner.emailVerifiedAt &&
				emailService.send({
					to: owner.email,
					...buildModerationMail({
						appBaseUrl: getAppBaseUrl(),
						locale,
						notice,
						contentType,
						reason,
						appealToken,
					}),
				}),
		])
		for (const result of results) {
			if (result.status === 'rejected') LogManager.error('Failed to notify moderation decision', result.reason)
		}
	})
}
