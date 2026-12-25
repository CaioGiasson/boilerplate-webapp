import { buildUser } from '../factories'
import {
	appendCallbackFlags,
	decideGoogleOAuthCallback,
	hasPendingEmailChange,
} from '@/utils/googleOAuthCallbackDecision'

describe('decideGoogleOAuthCallback', () => {
	it('sem usuário → pending_register', () => {
		const { decision, flags } = decideGoogleOAuthCallback({
			user: null,
			google: { sub: 'g-1', emailVerified: true },
		})
		expect(decision).toEqual({ action: 'pending_register' })
		expect(flags).toEqual({ emailChangeCancelled: false, googleEmailUnverified: false })
	})

	describe('conta já vinculada', () => {
		const decide = (overrides: Parameters<typeof buildUser>[0], emailVerified = true) =>
			decideGoogleOAuthCallback({
				user: buildUser({ googleLinkedAt: new Date(), passwordHash: 'hash', ...overrides }),
				google: { sub: 'g-1', emailVerified },
				matchedBy: 'email',
			}).decision.action

		it('a mesma conta Google entra, mesmo com o e-mail não confirmado por ele', () => {
			expect(decide({ googleSub: 'g-1' })).toBe('session')
			expect(decide({ googleSub: 'g-1' }, false)).toBe('session')
		})

		it('outra conta Google com o mesmo e-mail nunca entra sozinha', () => {
			expect(decide({ googleSub: 'outra', emailVerifiedAt: new Date() })).toBe('pending_link')
			expect(decide({ googleSub: 'outra', passwordHash: null })).toBe('password_login')
			expect(decide({ googleSub: 'outra', deletedAt: new Date() })).toBe('password_login')
		})

		it('vínculo antigo, sem o identificador, exige e-mail confirmado pelo Google', () => {
			expect(decide({ googleSub: null })).toBe('session')
			expect(decide({ googleSub: null }, false)).toBe('pending_link')
			expect(decide({ googleSub: null, passwordHash: null }, false)).toBe('password_login')
		})
	})

	it('usuário com googleLinkedAt → session sem link', () => {
		const user = buildUser({ googleLinkedAt: new Date() })
		const { decision } = decideGoogleOAuthCallback({
			user,
			google: { sub: 'g-1', emailVerified: true },
		})
		expect(decision).toEqual({
			action: 'session',
			linkGoogle: false,
			markVerified: true,
			clearVerified: false,
		})
	})

	describe('conta ainda sem Google', () => {
		const confirmed = { passwordHash: 'hash', googleLinkedAt: null, emailVerifiedAt: new Date() }
		const decide = (overrides: Parameters<typeof buildUser>[0], emailVerified = true, matchedBy?: 'pendingEmail') =>
			decideGoogleOAuthCallback({ user: buildUser(overrides), google: { sub: 'g-1', emailVerified }, matchedBy })
				.decision

		it('vincula sozinho quando os dois lados confirmaram o e-mail', () => {
			expect(decide(confirmed)).toEqual({
				action: 'session',
				linkGoogle: true,
				markVerified: false,
				clearVerified: false,
			})
		})

		it.each([
			['e-mail da conta não confirmado', { ...confirmed, emailVerifiedAt: null }],
			['troca de e-mail em andamento', { ...confirmed, pendingEmail: 'new@example.com' }],
			['2FA ligado', { ...confirmed, twoFactorEnabledAt: new Date() }],
			['Google desvinculado pela pessoa', { ...confirmed, googleUnlinkedAt: new Date() }],
		])('exige a senha: %s', (_case, overrides) => {
			expect(decide(overrides)).toEqual({ action: 'pending_link' })
		})

		it('exige a senha quando o Google não confirmou o e-mail; sem senha, volta ao login para criar uma', () => {
			expect(decide(confirmed, false)).toEqual({ action: 'pending_link' })
			expect(decide({ ...confirmed, passwordHash: null }, false)).toEqual({ action: 'password_login' })
		})

		it('e-mail que só está pendente nunca vincula', () => {
			expect(decide(confirmed, true, 'pendingEmail')).toEqual({ action: 'pending_link' })
			expect(decide({ ...confirmed, passwordHash: null }, true, 'pendingEmail')).toEqual({
				action: 'password_login',
			})
		})

		it('conta sem senha: o Google confirma o e-mail e vincula', () => {
			expect(decide({ passwordHash: null, googleLinkedAt: null })).toMatchObject({
				action: 'session',
				linkGoogle: true,
				markVerified: true,
			})
		})
	})

	it('cancela troca de e-mail pendente', () => {
		const user = buildUser({
			googleLinkedAt: new Date(),
			pendingEmail: 'new@example.com',
			emailTokenPurpose: 'change_new',
		})
		const { flags } = decideGoogleOAuthCallback({
			user,
			google: { sub: 'g-1', emailVerified: true },
			matchedBy: 'email',
		})
		expect(flags.emailChangeCancelled).toBe(true)
		expect(hasPendingEmailChange(user)).toBe(true)
	})

	it('match só via pendingEmail + googleLinkedAt → pending_link (sem session)', () => {
		const user = buildUser({
			googleLinkedAt: new Date(),
			passwordHash: 'hash',
			pendingEmail: 'attacker@gmail.com',
			emailTokenPurpose: 'change_new',
		})
		const { decision, flags } = decideGoogleOAuthCallback({
			user,
			google: { sub: 'g-1', emailVerified: true },
			matchedBy: 'pendingEmail',
		})
		expect(decision).toEqual({ action: 'pending_link' })
		expect(flags.emailChangeCancelled).toBe(true)
	})

	it('marca googleEmailUnverified e clearVerified quando Google não verificou', () => {
		const user = buildUser({
			googleLinkedAt: new Date(),
			googleSub: 'g-1',
			emailVerifiedAt: new Date(),
		})
		const { decision, flags } = decideGoogleOAuthCallback({
			user,
			google: { sub: 'g-1', emailVerified: false },
		})
		expect(flags.googleEmailUnverified).toBe(true)
		expect(decision).toMatchObject({ action: 'session', clearVerified: true, markVerified: false })
	})

	it('appendCallbackFlags adiciona query params', () => {
		expect(appendCallbackFlags('/perfil', { emailChangeCancelled: true, googleEmailUnverified: true })).toBe(
			'/perfil?emailChangeCancelled=1&googleEmailUnverified=1'
		)
		expect(appendCallbackFlags('/', { emailChangeCancelled: false, googleEmailUnverified: false })).toBe('/')
	})
})
