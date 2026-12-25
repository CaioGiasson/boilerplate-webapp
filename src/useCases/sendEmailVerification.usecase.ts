import type { AppLocale } from '@/constants/texts'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import UserRepository, { type PublicUser } from '@/repositories/User.repository'
import { NotFoundError, ValidationError } from '@/errors'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import { getAppBaseUrl } from '@/config/env'
import { buildEmailChallengeMail } from '@/utils/emailMessages'
import { createEmailToken, emailTokenExpiresAt } from '@/utils/emailToken'
import { toPublicUserWithSignedPhoto } from '@/utils/publicUserAccess'
import { sendEmailChallenge } from '@/utils/sendEmailChallenge'

type Input = {
	userId: string
	locale?: AppLocale
}

type Output = {
	user: PublicUser
	sent: boolean
}

/**
 * Issues (or re-issues) a signup/account verification challenge to the current email.
 */
export default class SendEmailVerification extends UseCaseMasterPort<Input, Output> {
	constructor(private readonly emailService: EmailPort = getEmailService()) {
		super()
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) {
			throw new ValidationError('User id is required')
		}
	}

	async execute(input: Input, injectables: Injectables): Promise<Output> {
		const userRepository = new UserRepository(injectables.prisma)
		const user = await userRepository.findById(input.userId.trim())
		if (!user) {
			throw new NotFoundError('User not found')
		}

		if (user.emailVerifiedAt) {
			return { user: await toPublicUserWithSignedPhoto(user), sent: false }
		}

		const { token, hash } = createEmailToken()
		const updated = await userRepository.setEmailChallenge(user.id, {
			tokenHash: hash,
			purpose: 'verify',
			expiresAt: emailTokenExpiresAt(),
			pendingEmail: null,
		})

		const mail = buildEmailChallengeMail({
			appBaseUrl: getAppBaseUrl(),
			locale: input.locale ?? 'en',
			token,
			purpose: 'verify',
		})
		injectables.afterCommit(() =>
			sendEmailChallenge({
				emailService: this.emailService,
				message: { to: user.email, ...mail },
				previous: user,
				sentHash: hash,
			})
		)

		return { user: await toPublicUserWithSignedPhoto(updated), sent: true }
	}
}
