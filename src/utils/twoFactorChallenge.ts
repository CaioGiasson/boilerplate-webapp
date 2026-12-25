import { SignJWT, jwtVerify } from 'jose'
import { getJwtAudience, getJwtIssuer, getJwtSecret } from '@/config/env'
import { UnauthorizedError } from '@/errors'

/** Quanto tempo o usuário tem para digitar o código depois de acertar a senha. */
export const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 5 * 60

const PURPOSE = '2fa-login'

/** Audiência própria: o desafio nunca é aceito como token de sessão (`verifySessionToken` exige a audiência da sessão). */
function challengeAudience(): string {
	return `${getJwtAudience()}:2fa`
}

/** Milissegundos da última revogação em massa; muda quando a senha muda. */
export function revocationStamp(user: { sessionsRevokedAt: Date | null }): number {
	return user.sessionsRevokedAt?.getTime() ?? 0
}

/**
 * Emitido após a senha correta quando a conta tem 2FA; só serve para `POST /auth/2fa/verify`.
 * Leva o carimbo de revogação lido junto com o hash da senha, e não a hora: um login que cruza com a troca de senha
 * termina depois dela, mas conferiu a senha antiga.
 */
export async function signTwoFactorChallenge(user: { id: string; sessionsRevokedAt: Date | null }): Promise<string> {
	const nowSeconds = Math.floor(Date.now() / 1000)
	return new SignJWT({ userId: user.id, purpose: PURPOSE, revokedAtMs: revocationStamp(user) })
		.setProtectedHeader({ alg: 'HS256' })
		.setIssuer(getJwtIssuer())
		.setAudience(challengeAudience())
		.setIssuedAt(nowSeconds)
		.setExpirationTime(nowSeconds + TWO_FACTOR_CHALLENGE_TTL_SECONDS)
		.sign(getJwtSecret())
}

export type TwoFactorChallenge = {
	userId: string
	/** Só vale enquanto for igual ao `revocationStamp` da conta. */
	revokedAtMs: number
}

/** Qualquer falha (assinatura, expiração, finalidade) responde o mesmo 401. */
export async function verifyTwoFactorChallenge(token: string): Promise<TwoFactorChallenge> {
	try {
		const { payload } = await jwtVerify(token, getJwtSecret(), {
			issuer: getJwtIssuer(),
			audience: challengeAudience(),
		})
		if (payload.purpose !== PURPOSE || typeof payload.userId !== 'string' || !payload.userId) {
			throw new UnauthorizedError('Invalid two-factor challenge')
		}
		// Sem o carimbo, o desafio saiu de uma versão anterior do app: basta entrar de novo.
		if (typeof payload.revokedAtMs !== 'number') throw new UnauthorizedError('Invalid two-factor challenge')
		return { userId: payload.userId, revokedAtMs: payload.revokedAtMs }
	} catch {
		throw new UnauthorizedError('Invalid two-factor challenge')
	}
}
