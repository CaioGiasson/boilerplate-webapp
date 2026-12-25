import { SignJWT, jwtVerify } from 'jose'
import { getJwtAudience, getJwtSecret } from '@/config/env'
import { MODERATED_CONTENT_TYPES, type ModeratedContentType } from '@/constants/moderation'
import { UnauthorizedError } from '@/errors'

const TTL = '180d'

/** Audiência própria: o link de recurso nunca é aceito como sessão. */
const audience = () => `${getJwtAudience()}:appeal`

export type AppealTarget = { contentType: ModeratedContentType; contentId: string }

/**
 * Deixa recorrer sem entrar no app, porque quem foi banido não entra. Só serve para ler a decisão e enviar o recurso.
 * As chaves são curtas para o link caber na notificação (`NOTIFICATION_LINK_MAX_LENGTH`).
 */
export async function signAppealToken(contentType: ModeratedContentType, contentId: string): Promise<string> {
	return new SignJWT({ t: contentType, i: contentId })
		.setProtectedHeader({ alg: 'HS256' })
		.setAudience(audience())
		.setExpirationTime(TTL)
		.sign(getJwtSecret())
}

export async function verifyAppealToken(token: string): Promise<AppealTarget> {
	try {
		const { payload } = await jwtVerify(token, getJwtSecret(), { audience: audience() })
		const contentType = MODERATED_CONTENT_TYPES.find((type) => type === payload.t)
		if (contentType && typeof payload.i === 'string') return { contentType, contentId: payload.i }
	} catch {
		// Assinatura, validade ou formato: a resposta é a mesma.
	}
	throw new UnauthorizedError('Invalid appeal link', 'INVALID_APPEAL_LINK')
}
