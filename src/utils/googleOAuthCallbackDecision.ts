import type { UserEntity } from '@/repositories/User.dto'
import type { GoogleUserInfo } from '@/services/GoogleOAuth/googleOAuth.port'
import { APP_INVALID_ORIGIN } from '@/constants/app'

export type GoogleCallbackFlags = {
	emailChangeCancelled: boolean
	googleEmailUnverified: boolean
}

export type GoogleCallbackDecision =
	| { action: 'session'; linkGoogle: boolean; markVerified: boolean; clearVerified: boolean }
	| { action: 'pending_link' }
	| { action: 'pending_register' }
	| { action: 'deletion_decision' }
	/** O Google sozinho não abre: conta em exclusão, ou conta sem senha para confirmar o vínculo. Volta ao login. */
	| { action: 'password_login' }

export function hasPendingEmailChange(user: UserEntity): boolean {
	if (user.pendingEmail) {
		return true
	}
	const purpose = user.emailTokenPurpose
	return purpose === 'change_old' || purpose === 'change_new'
}

/**
 * Vínculo sem pedir a senha (ADR-010). Exige que os dois lados tenham confirmado o mesmo e-mail: numa conta não
 * confirmada, a senha pode ser de quem cadastrou o e-mail alheio. Troca de e-mail em andamento e 2FA também pedem
 * a senha; o login com Google não passa pelo 2FA, e ligá-lo sozinho seria um desvio. Quem desvinculou só vincula de
 * novo com a senha. Conta sem senha não tem o que confirmar, então basta o Google.
 */
function canLinkWithoutPassword(user: UserEntity, googleEmailVerified: boolean): boolean {
	if (!googleEmailVerified) return false
	if (!user.passwordHash) return true
	return (
		Boolean(user.emailVerifiedAt) &&
		!hasPendingEmailChange(user) &&
		!user.twoFactorEnabledAt &&
		!user.googleUnlinkedAt
	)
}

type GoogleIdentity = Pick<GoogleUserInfo, 'sub' | 'emailVerified'>

/**
 * O Google que chegou é o do vínculo. O mesmo e-mail pode estar em outra conta Google, por isso vale o `sub`. Vínculo
 * anterior a esse campo aceita só e-mail confirmado pelo Google, e o login guarda o `sub`.
 */
function isLinkedGoogle(user: UserEntity, google: GoogleIdentity): boolean {
	if (!user.googleLinkedAt) return false
	return user.googleSub ? user.googleSub === google.sub : google.emailVerified
}

/**
 * Pure decision for Google OAuth callback after user lookup.
 * Side effects (DB writes, cookies) are applied by the use case.
 *
 * `matchedBy: 'pendingEmail'` means Google's email equals a pending email-change target,
 * not the account's current email. In that case never treat `googleLinkedAt` as proof of
 * identity for this Google address (link was for another email) — always require password.
 */
export function decideGoogleOAuthCallback(input: {
	user: UserEntity | null
	google: GoogleIdentity
	matchedBy?: 'email' | 'pendingEmail'
}): { decision: GoogleCallbackDecision; flags: GoogleCallbackFlags } {
	const flags: GoogleCallbackFlags = {
		emailChangeCancelled: false,
		googleEmailUnverified: false,
	}

	const user = input.user
	if (!user) {
		return { decision: { action: 'pending_register' }, flags }
	}

	const matchesEmail = input.matchedBy !== 'pendingEmail'
	const linked = matchesEmail && isLinkedGoogle(user, input.google)
	const linksNow = matchesEmail && !user.googleLinkedAt && canLinkWithoutPassword(user, input.google.emailVerified)

	if (user.deletedAt) {
		return { decision: { action: linked || linksNow ? 'deletion_decision' : 'password_login' }, flags }
	}

	if (hasPendingEmailChange(user)) {
		flags.emailChangeCancelled = true
	}

	if (!input.google.emailVerified && user.emailVerifiedAt) {
		flags.googleEmailUnverified = true
	}

	if (linked) {
		return {
			decision: {
				action: 'session',
				linkGoogle: false,
				markVerified: input.google.emailVerified && !user.emailVerifiedAt,
				clearVerified: flags.googleEmailUnverified,
			},
			flags,
		}
	}

	if (!linksNow) {
		return { decision: { action: user.passwordHash ? 'pending_link' : 'password_login' }, flags }
	}

	return {
		decision: { action: 'session', linkGoogle: true, markVerified: !user.emailVerifiedAt, clearVerified: false },
		flags,
	}
}

export function appendCallbackFlags(path: string, flags: GoogleCallbackFlags): string {
	const url = new URL(path, APP_INVALID_ORIGIN)
	if (flags.emailChangeCancelled) {
		url.searchParams.set('emailChangeCancelled', '1')
	}
	if (flags.googleEmailUnverified) {
		url.searchParams.set('googleEmailUnverified', '1')
	}
	return `${url.pathname}${url.search}${url.hash}`
}
