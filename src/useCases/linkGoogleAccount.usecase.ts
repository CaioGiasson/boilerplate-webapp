import SettingsManager from '@/managers/Settings.manager'
import { getAppBaseUrl } from '@/config/env'
import type { AppLocale } from '@/constants/texts'
import LogManager from '@/managers/Log.manager'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import ActiveSessionRepository from '@/repositories/ActiveSession.repository'
import UserRepository, { type PublicUser } from '@/repositories/User.repository'
import { UnauthorizedError, ValidationError } from '@/errors'
import { getJwtTtlSeconds } from '@/config/env'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import { assertCanSignIn } from '@/useCases/shared/loginRestriction'
import { linkGoogle } from '@/useCases/shared/linkGoogle'
import { consumeLoginSecondFactor, type SecondFactorInput } from '@/useCases/shared/secondFactor'
import { buildGoogleLinkedMail, buildNewLoginMail } from '@/utils/emailMessages'
import { verifyGoogleOAuthPendingToken } from '@/utils/googleOAuthCookies'
import { verifyPassword } from '@/utils/password'
import { PASSWORD_MAX_LENGTH } from '@/utils/passwordPolicy'
import { toPublicUserWithSignedPhoto } from '@/utils/publicUserAccess'
import { resolveSessionDeviceId, signSessionToken } from '@/utils/session'
import { safeReturnUrl } from '@/utils/safeReturnUrl'

type Input = SecondFactorInput & {
	password: string
	pendingCookie?: string | null
	deviceCookie?: string | null
	/** Navegador e sistema, para a lista de sessões (`describeDevice`). */
	deviceName?: string | null
	/** Idioma do pedido, usado no e-mail quando a pessoa não escolheu um nas configurações. */
	locale?: AppLocale
}

type Output = {
	user: PublicUser
	token: string
	ttlSeconds: number
	device: string
	returnUrl: string
}

/**
 * Links Google to an existing password account after the user confirms with their current password.
 * Does not overwrite name/photo.
 */
export default class LinkGoogleAccount extends UseCaseMasterPort<Input, Output> {
	constructor(private readonly emailService: EmailPort = getEmailService()) {
		super()
	}

	async validate(input: Input): Promise<void> {
		if (!input.pendingCookie?.trim()) {
			throw new UnauthorizedError('Missing Google link session')
		}
		if (!input.password) {
			throw new ValidationError('Password is required')
		}
		if (input.password.length > PASSWORD_MAX_LENGTH) {
			throw new ValidationError('Password must be at most 128 characters')
		}
	}

	async execute(input: Input, injectables: Injectables): Promise<Output> {
		const pending = await verifyGoogleOAuthPendingToken(input.pendingCookie!.trim())
		if (pending.flow !== 'link' || !pending.userId) {
			throw new UnauthorizedError('Invalid Google link session')
		}

		const userRepository = new UserRepository(injectables.prisma)
		// Resolve by userId from callback (supports match via current or pending email).
		const user = await userRepository.findById(pending.userId)
		if (!user) {
			throw new UnauthorizedError('Invalid credentials')
		}
		if (!user.passwordHash) {
			throw new UnauthorizedError('Invalid credentials')
		}

		const valid = await verifyPassword(user.passwordHash, input.password)
		if (!valid) {
			throw new UnauthorizedError('Invalid credentials')
		}

		await assertCanSignIn(user, injectables.prisma)

		if (user.twoFactorEnabledAt) {
			if (!input.code?.trim() && !input.recoveryCode?.trim()) {
				throw new UnauthorizedError('Two-factor code is required', 'TWO_FACTOR_REQUIRED')
			}
			await consumeLoginSecondFactor(user.id, input, injectables.prisma)
		}

		let working = user

		if (pending.emailChangeCancelled) {
			working = await userRepository.clearEmailChangeChallenge(working.id)
		}

		// Achada pelo e-mail pendente: a conta segue com o e-mail atual, e o login do Google não a encontraria por ele.
		const sameEmail = pending.email === working.email
		const newlyLinked = sameEmail && (!working.googleLinkedAt || working.googleSub !== pending.googleSub)
		if (newlyLinked) {
			working = await linkGoogle(working, pending.googleSub, 'password', injectables)
		}

		if (sameEmail && pending.emailVerified && !working.emailVerifiedAt) {
			working = await userRepository.markEmailVerified(working.id)
		} else if (sameEmail && (pending.googleEmailUnverified || !pending.emailVerified) && working.emailVerifiedAt) {
			working = await userRepository.clearEmailVerified(working.id)
		}

		const device = resolveSessionDeviceId(input.deviceCookie)
		const { token, jti, exp } = await signSessionToken({
			userId: working.id,
			device,
		})

		const activeSessionRepository = new ActiveSessionRepository(injectables.prisma)
		await activeSessionRepository.create({
			userId: working.id,
			jti,
			device,
			deviceName: input.deviceName,
			exp,
		})

		// O vínculo pode ter tirado a confirmação do e-mail; quem já o tinha confirmado recebe o aviso mesmo assim.
		if (working.emailVerifiedAt || (newlyLinked && user.emailVerifiedAt)) {
			injectables.afterCommit(async () => {
				try {
					const mail = (newlyLinked ? buildGoogleLinkedMail : buildNewLoginMail)({
						appBaseUrl: getAppBaseUrl(),
						locale: SettingsManager.locale(working, input.locale),
					})
					await this.emailService.send({
						to: working.email,
						...mail,
					})
				} catch (error: unknown) {
					LogManager.error('Failed to send login email after Google link', error)
				}
			})
		}

		await userRepository.updateLastLoginDevice(working.id, device)

		return {
			user: await toPublicUserWithSignedPhoto(working),
			token,
			ttlSeconds: getJwtTtlSeconds(),
			device,
			returnUrl: safeReturnUrl(pending.returnUrl),
		}
	}
}
