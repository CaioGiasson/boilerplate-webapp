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
	/** Conta em exclusão que o Google sozinho não abre: a decisão fica para o login com senha (e 2FA). */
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
 * a senha; o login com Google não passa pelo 2FA, e ligá-lo sozinho seria um desvio. Conta sem senha não tem o que
 * confirmar, então basta o Google.
 */
function canLinkWithoutPassword(user: UserEntity, googleEmailVerified: boolean): boolean {
	if (!googleEmailVerified) return false
	if (!user.passwordHash) return true
	return Boolean(user.emailVerifiedAt) && !hasPendingEmailChange(user) && !user.twoFactorEnabledAt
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
	google: Pick<GoogleUserInfo, 'emailVerified'>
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

	if (user.deletedAt) {
		const opensWithGoogle =
			input.matchedBy !== 'pendingEmail' &&
			(Boolean(user.googleLinkedAt) || canLinkWithoutPassword(user, input.google.emailVerified))
		return { decision: { action: opensWithGoogle ? 'deletion_decision' : 'password_login' }, flags }
	}

	if (hasPendingEmailChange(user)) {
		flags.emailChangeCancelled = true
	}

	if (!input.google.emailVerified && user.emailVerifiedAt) {
		flags.googleEmailUnverified = true
	}

	// Pending-email-only match: attacker could own the pending address while the victim
	// still has Google linked under their current email — never auto-session.
	if (input.matchedBy === 'pendingEmail') {
		return { decision: { action: 'pending_link' }, flags }
	}

	if (user.googleLinkedAt) {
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

	if (!canLinkWithoutPassword(user, input.google.emailVerified)) {
		return { decision: { action: 'pending_link' }, flags }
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
