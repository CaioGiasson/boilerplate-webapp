import SettingsManager from '@/managers/Settings.manager'
import { getAppBaseUrl } from '@/config/env'
import type { AppLocale } from '@/constants/texts'
import { signAppealToken } from '@/utils/appealToken'
import { runExternalCallThenTransaction } from '@/utils/workUnitPhases'
import LogManager from '@/managers/Log.manager'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import ActiveSessionRepository from '@/repositories/ActiveSession.repository'
import UserRepository, { type PublicUser, type UserEntity } from '@/repositories/User.repository'
import { UnauthorizedError, ValidationError } from '@/errors'
import { getJwtTtlSeconds } from '@/config/env'
import { accountDeletionDeadline, isWithinAccountDeletionQuarantine } from '@/constants/accountDeletion'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import { getGoogleOAuthService } from '@/services/GoogleOAuth/GoogleOAuth.service'
import type { GoogleOAuthPort, GoogleUserInfo } from '@/services/GoogleOAuth/googleOAuth.port'
import { canSignIn } from '@/useCases/shared/loginRestriction'
import { linkGoogle } from '@/useCases/shared/linkGoogle'
import { buildGoogleLinkedMail, buildNewLoginMail } from '@/utils/emailMessages'
import {
	GOOGLE_OAUTH_COOKIE_TTL_SECONDS,
	signGoogleOAuthPendingToken,
	verifyGoogleOAuthStateToken,
	type GoogleOAuthPendingFlow,
} from '@/utils/googleOAuthCookies'
import {
	appendCallbackFlags,
	decideGoogleOAuthCallback,
	type GoogleCallbackFlags,
} from '@/utils/googleOAuthCallbackDecision'
import { toPublicUserWithSignedPhoto } from '@/utils/publicUserAccess'
import { resolveSessionDeviceId, signSessionToken } from '@/utils/session'
import { safeReturnUrl } from '@/utils/safeReturnUrl'

type Input = {
	code?: string | null
	state?: string | null
	stateCookie?: string | null
	deviceCookie?: string | null
	/** Navegador e sistema, para a lista de sessões (`describeDevice`). */
	deviceName?: string | null
	/** Idioma do pedido, usado no e-mail quando a pessoa não escolheu um nas configurações. */
	locale?: AppLocale
}

export type GoogleOAuthCallbackSessionResult = {
	kind: 'session'
	user: PublicUser
	token: string
	ttlSeconds: number
	device: string
	redirectPath: string
	flags: GoogleCallbackFlags
}

export type GoogleOAuthCallbackPendingResult = {
	kind: 'pending'
	flow: GoogleOAuthPendingFlow
	pendingToken: string
	ttlSeconds: number
	redirectPath: string
	flags: GoogleCallbackFlags
}

export type GoogleOAuthCallbackDeletionDecisionResult = {
	kind: 'deletion_decision'
	token: string
	ttlSeconds: number
	device: string
	redirectPath: string
	deletedAt: Date
	deadlineAt: Date
	flags: GoogleCallbackFlags
}

/** Volta à tela de login, ou à do recurso se a conta está banida, com o motivo na URL e sem sessão. */
export type GoogleOAuthCallbackBackToLoginResult = {
	kind: 'back_to_login'
	redirectPath: string
}

type Output =
	| GoogleOAuthCallbackSessionResult
	| GoogleOAuthCallbackPendingResult
	| GoogleOAuthCallbackDeletionDecisionResult
	| GoogleOAuthCallbackBackToLoginResult

export default class HandleGoogleOAuthCallback extends UseCaseMasterPort<Input, Output> {
	constructor(
		private readonly googleOAuth: GoogleOAuthPort = getGoogleOAuthService(),
		private readonly emailService: EmailPort = getEmailService()
	) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.code?.trim()) {
			throw new ValidationError('Authorization code is required')
		}
		if (!input.state?.trim()) {
			throw new ValidationError('OAuth state is required')
		}
		if (!input.stateCookie?.trim()) {
			throw new UnauthorizedError('Missing OAuth state cookie')
		}
	}

	async execute(input: Input): Promise<Output> {
		const stateClaims = await verifyGoogleOAuthStateToken(input.stateCookie!.trim())
		if (stateClaims.state !== input.state!.trim()) {
			throw new UnauthorizedError('OAuth state mismatch')
		}

		const returnUrl = safeReturnUrl(stateClaims.returnUrl)
		// O código só pode ser trocado uma vez, então fica fora da transação, que pode ser repetida.
		return runExternalCallThenTransaction({
			externalCall: async () => {
				const { accessToken } = await this.googleOAuth.exchangeCode(input.code!.trim())
				return this.googleOAuth.fetchUserInfo(accessToken)
			},
			transactionPhase: (injectables, google) => this.applyLogin(input, google, returnUrl, injectables),
		})
	}

	private async applyLogin(
		input: Input,
		google: GoogleUserInfo,
		returnUrl: string,
		injectables: Injectables
	): Promise<Output> {
		const userRepository = new UserRepository(injectables.prisma)
		const resolved = await resolveUserByGoogleEmail(userRepository, google.email)
		const user = resolved?.user ?? null
		if (!user?.bannedAt && !(await canSignIn(user, injectables.prisma))) {
			return { kind: 'back_to_login', redirectPath: '/login?loginRestricted=1' }
		}
		const { decision, flags } = decideGoogleOAuthCallback({
			user,
			google,
			matchedBy: resolved?.matchedBy,
		})

		if (user?.deletedAt && !isWithinAccountDeletionQuarantine(user.deletedAt)) {
			throw new UnauthorizedError('Invalid credentials')
		}

		// O link do recurso só vai para quem provou ser o dono. Os outros seguem para a senha, que confere o banimento.
		if (user?.bannedAt && (decision.action === 'session' || decision.action === 'deletion_decision')) {
			const token = await signAppealToken('account', user.id)
			return { kind: 'back_to_login', redirectPath: `/appeal?token=${token}` }
		}

		if (decision.action === 'password_login') {
			return { kind: 'back_to_login', redirectPath: '/login?googlePasswordRequired=1' }
		}

		if (decision.action === 'deletion_decision') {
			if (!user) throw new UnauthorizedError('Invalid credentials')
			if (user.googleLinkedAt && !user.googleSub) await userRepository.rememberGoogleSub(user.id, google.sub)
			return this.deletionDecisionResult(user, input, flags, injectables)
		}

		if (decision.action === 'pending_register') {
			return this.pendingResult('register', google, returnUrl, flags, null)
		}

		if (decision.action === 'pending_link') {
			if (!user) {
				throw new UnauthorizedError('User not found for Google link')
			}
			// Do not mutate the account before password confirmation — link use case applies flags.
			return this.pendingResult('link', google, returnUrl, flags, user.id)
		}

		if (!user) {
			throw new UnauthorizedError('User not found for Google login')
		}

		let working: UserEntity = user

		if (flags.emailChangeCancelled) {
			working = await userRepository.clearEmailChangeChallenge(working.id)
		}

		if (decision.clearVerified) {
			working = await userRepository.clearEmailVerified(working.id)
		} else if (decision.markVerified) {
			working = await userRepository.markEmailVerified(working.id)
		}

		if (decision.linkGoogle) {
			working = await linkGoogle(working, google.sub, 'automatic', injectables)
		} else if (!working.googleSub) {
			await userRepository.rememberGoogleSub(working.id, google.sub)
		}

		return this.sessionResult(working, input, returnUrl, flags, decision.linkGoogle, injectables)
	}

	private async pendingResult(
		flow: GoogleOAuthPendingFlow,
		google: GoogleUserInfo,
		returnUrl: string,
		flags: GoogleCallbackFlags,
		userId: string | null
	): Promise<GoogleOAuthCallbackPendingResult> {
		const pendingToken = await signGoogleOAuthPendingToken({
			flow,
			email: google.email,
			googleSub: google.sub,
			userId,
			name: google.name,
			picture: google.picture,
			emailVerified: google.emailVerified,
			returnUrl,
			emailChangeCancelled: flags.emailChangeCancelled,
			googleEmailUnverified: flags.googleEmailUnverified,
		})

		const basePath = flow === 'link' ? '/login/google/link' : '/register/google'
		return {
			kind: 'pending',
			flow,
			pendingToken,
			ttlSeconds: GOOGLE_OAUTH_COOKIE_TTL_SECONDS,
			redirectPath: appendCallbackFlags(basePath, flags),
			flags,
		}
	}

	private async deletionDecisionResult(
		user: UserEntity,
		input: Input,
		flags: GoogleCallbackFlags,
		injectables: Injectables
	): Promise<GoogleOAuthCallbackDeletionDecisionResult> {
		const device = resolveSessionDeviceId(input.deviceCookie)
		const { token, jti, exp } = await signSessionToken({
			userId: user.id,
			device,
		})

		const activeSessionRepository = new ActiveSessionRepository(injectables.prisma)
		await activeSessionRepository.create({
			userId: user.id,
			jti,
			device,
			deviceName: input.deviceName,
			exp,
		})

		const deletedAt = user.deletedAt!
		return {
			kind: 'deletion_decision',
			token,
			ttlSeconds: getJwtTtlSeconds(),
			device,
			redirectPath: appendCallbackFlags('/account-delete?decision=1', flags),
			deletedAt,
			deadlineAt: accountDeletionDeadline(deletedAt),
			flags,
		}
	}

	private async sessionResult(
		user: UserEntity,
		input: Input,
		returnUrl: string,
		flags: GoogleCallbackFlags,
		newlyLinked: boolean,
		injectables: Injectables
	): Promise<GoogleOAuthCallbackSessionResult> {
		const device = resolveSessionDeviceId(input.deviceCookie)
		const { token, jti, exp } = await signSessionToken({
			userId: user.id,
			device,
		})

		const activeSessionRepository = new ActiveSessionRepository(injectables.prisma)
		await activeSessionRepository.create({
			userId: user.id,
			jti,
			device,
			deviceName: input.deviceName,
			exp,
		})

		// Todo login com Google avisa por e-mail; no vínculo, o aviso é o do vínculo.
		if (user.emailVerifiedAt) {
			injectables.afterCommit(async () => {
				try {
					const mail = (newlyLinked ? buildGoogleLinkedMail : buildNewLoginMail)({
						appBaseUrl: getAppBaseUrl(),
						locale: SettingsManager.locale(user, input.locale),
					})
					await this.emailService.send({
						to: user.email,
						...mail,
					})
				} catch (error: unknown) {
					LogManager.error('Failed to send login email after Google login', error)
				}
			})
		}

		const userRepository = new UserRepository(injectables.prisma)
		await userRepository.updateLastLoginDevice(user.id, device)

		return {
			kind: 'session',
			user: await toPublicUserWithSignedPhoto(user),
			token,
			ttlSeconds: getJwtTtlSeconds(),
			device,
			redirectPath: appendCallbackFlags(returnUrl, flags),
			flags,
		}
	}
}

async function resolveUserByGoogleEmail(
	userRepository: UserRepository,
	email: string
): Promise<{ user: UserEntity; matchedBy: 'email' | 'pendingEmail' } | null> {
	const byEmail = await userRepository.findByEmailIncludingDeleted(email)
	if (byEmail) {
		return { user: byEmail, matchedBy: 'email' }
	}
	const byPending = await userRepository.findByPendingEmail(email)
	if (byPending) {
		return { user: byPending, matchedBy: 'pendingEmail' }
	}
	return null
}
