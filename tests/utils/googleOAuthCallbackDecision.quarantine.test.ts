import { decideGoogleOAuthCallback } from '@/utils/googleOAuthCallbackDecision'
import { buildUser } from '../factories/user.factory'

describe('decideGoogleOAuthCallback — quarentena', () => {
	const deletedAt = new Date('2026-08-01T00:00:00.000Z')
	const confirmed = { deletedAt, passwordHash: 'hash', googleLinkedAt: null, emailVerifiedAt: new Date() }

	it.each([
		['Google já vinculado', { ...confirmed, googleLinkedAt: new Date() }, 'deletion_decision'],
		['e-mail confirmado dos dois lados', confirmed, 'deletion_decision'],
		['conta não confirmada', { ...confirmed, emailVerifiedAt: null }, 'password_login'],
		['2FA ligado', { ...confirmed, twoFactorEnabledAt: new Date() }, 'password_login'],
	])('conta em exclusão, %s → %s', (_case, overrides, action) => {
		const { decision } = decideGoogleOAuthCallback({
			user: buildUser(overrides),
			google: { sub: 'g-1', emailVerified: true },
			matchedBy: 'email',
		})
		expect(decision.action).toBe(action)
	})
})
