import type { AppLocale } from '@/constants/texts'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import UserRepository, { isUniqueConstraintError, type PublicUser } from '@/repositories/User.repository'
import { ConflictError, NotFoundError, ValidationError } from '@/errors'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import { getAppBaseUrl } from '@/config/env'
import { buildAccountVerifiedMail, buildEmailChallengeMail } from '@/utils/emailMessages'
import {
	EMAIL_CODE_LENGTH,
	createEmailToken,
	emailTokenExpiresAt,
	hashEmailToken,
	normalizeEmailToken,
} from '@/utils/emailToken'
import { toPublicUserWithSignedPhoto } from '@/utils/publicUserAccess'
import LogManager from '@/managers/Log.manager'
import { sendEmailChallenge } from '@/utils/sendEmailChallenge'

type Input = {
	token: string
	locale?: AppLocale
}

type Output = {
	user: PublicUser
}

/**
 * Consumes an email challenge token (verify | change_old | change_new).
 */
export default class ConfirmEmailChallenge extends UseCaseMasterPort<Input, Output> {
	constructor(private readonly emailService: EmailPort = getEmailService()) {
		super()
	}

	async validate(input: Input): Promise<void> {
		const code = normalizeEmailToken(input.token ?? '')
		if (code.length !== EMAIL_CODE_LENGTH) {
			throw new ValidationError(`A valid ${EMAIL_CODE_LENGTH}-character code is required`)
		}
	}

	async execute(input: Input, injectables: Injectables): Promise<Output> {
		const userRepository = new UserRepository(injectables.prisma)
		const hash = hashEmailToken(input.token)
		const user = await userRepository.findByEmailTokenHash(hash)
		if (!user || !user.emailTokenPurpose || !user.emailTokenExpiresAt) {
			throw new NotFoundError('Invalid or expired token')
		}
		if (user.emailTokenExpiresAt.getTime() < Date.now()) {
			await userRepository.clearEmailChallenge(user.id)
			throw new ValidationError('Invalid or expired token')
		}

		const locale = input.locale ?? 'en'

		if (user.emailTokenPurpose === 'verify') {
			const updated = await userRepository.markEmailVerified(user.id)
			injectables.afterCommit(async () => {
				try {
					const mail = buildAccountVerifiedMail({ appBaseUrl: getAppBaseUrl(), locale })
					await this.emailService.send({
						to: updated.email,
						...mail,
					})
				} catch (error: unknown) {
					LogManager.error('Failed to send account-verified email', error)
				}
			})
			return { user: await toPublicUserWithSignedPhoto(updated) }
		}

		if (user.emailTokenPurpose === 'change_old') {
			if (!user.pendingEmail) {
				throw new ValidationError('Invalid or expired token')
			}
			const { pendingEmail } = user
			const { token, hash: nextHash } = createEmailToken()
			const updated = await userRepository.setEmailChallenge(user.id, {
				tokenHash: nextHash,
				purpose: 'change_new',
				expiresAt: emailTokenExpiresAt(),
				pendingEmail,
			})
			const mail = buildEmailChallengeMail({
				appBaseUrl: getAppBaseUrl(),
				locale,
				token,
				purpose: 'change_new',
			})
			injectables.afterCommit(() =>
				sendEmailChallenge({
					emailService: this.emailService,
					message: { to: pendingEmail, ...mail },
					previous: user,
					sentHash: nextHash,
				})
			)
			return { user: await toPublicUserWithSignedPhoto(updated) }
		}

		if (user.emailTokenPurpose === 'change_new') {
			if (!user.pendingEmail) {
				throw new ValidationError('Invalid or expired token')
			}
			try {
				const updated = await userRepository.applyPendingEmail(user.id, user.pendingEmail)
				await new AuditEventRepository(injectables.prisma).record({
					action: 'user.email_changed',
					actorType: 'user',
					actorId: user.id,
					targetUserId: user.id,
				})
				return { user: await toPublicUserWithSignedPhoto(updated) }
			} catch (error: unknown) {
				if (isUniqueConstraintError(error)) {
					throw new ConflictError('Could not complete email change')
				}
				throw error
			}
		}

		throw new ValidationError('Invalid or expired token')
	}
}
