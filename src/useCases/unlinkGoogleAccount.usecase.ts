import { getAppBaseUrl } from '@/config/env'
import type { AppLocale } from '@/constants/texts'
import { NotFoundError, UnauthorizedError, ValidationError } from '@/errors'
import LogManager from '@/managers/Log.manager'
import SettingsManager from '@/managers/Settings.manager'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import UserRepository from '@/repositories/User.repository'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import { buildGoogleUnlinkedMail } from '@/utils/emailMessages'
import { verifyPassword } from '@/utils/password'
import { PASSWORD_MAX_LENGTH } from '@/utils/passwordPolicy'

type Input = {
	userId: string
	password: string
	/** Idioma do pedido, usado no e-mail quando a pessoa não escolheu um nas configurações. */
	locale?: AppLocale
}

type Output = { ok: true }

/** Desvincula o Google. Exige a senha: sem ela, a conta ficaria sem forma de entrar. As sessões abertas continuam. */
export default class UnlinkGoogleAccount extends UseCaseMasterPort<Input, Output> {
	constructor(private readonly emailService: EmailPort = getEmailService()) {
		super()
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
		if (!input.password) throw new ValidationError('Password is required')
		if (input.password.length > PASSWORD_MAX_LENGTH)
			throw new ValidationError('Password must be at most 128 characters')
	}

	async execute(input: Input, injectables: Injectables): Promise<Output> {
		const userRepository = new UserRepository(injectables.prisma)
		const user = await userRepository.findById(input.userId)
		if (!user) throw new NotFoundError('User not found')
		if (!user.googleLinkedAt) throw new ValidationError('Google is not linked', 'GOOGLE_NOT_LINKED')
		if (!user.passwordHash) throw new ValidationError('Set a password first', 'PASSWORD_REQUIRED')
		if (!(await verifyPassword(user.passwordHash, input.password)))
			throw new UnauthorizedError('Current password is invalid')

		await userRepository.unlinkGoogle(user.id)
		await new AuditEventRepository(injectables.prisma).record({
			action: 'user.google_unlinked',
			actorType: 'user',
			actorId: user.id,
			targetUserId: user.id,
		})

		if (user.emailVerifiedAt) {
			injectables.afterCommit(async () => {
				try {
					const mail = buildGoogleUnlinkedMail({
						appBaseUrl: getAppBaseUrl(),
						locale: SettingsManager.locale(user, input.locale),
					})
					await this.emailService.send({ to: user.email, ...mail })
				} catch (error: unknown) {
					LogManager.error('Failed to send Google unlinked email', error)
				}
			})
		}

		return { ok: true }
	}
}
