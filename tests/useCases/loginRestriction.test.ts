import { ForbiddenError } from '@/errors'
import LoginUser from '@/useCases/loginUser.usecase'
import RegisterUser from '@/useCases/registerUser.usecase'
import { assertCanSignIn, canSignIn } from '@/useCases/shared/loginRestriction'
import { verifyAppealToken } from '@/utils/appealToken'
import { hashPassword } from '@/utils/password'
import { buildUser } from '../factories'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'

const prismaWith = (value: unknown) =>
	({ featureFlag: { findFirst: jest.fn().mockResolvedValue(value === undefined ? null : { value }) } }) as never

describe('login restrito', () => {
	beforeAll(() => {
		process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters'
	})

	it.each([
		['sem a flag, todos entram', undefined, buildUser(), true],
		['desligado, todos entram', false, null, true],
		['ligado, conta comum não entra', true, buildUser(), false],
		['ligado, quem não tem conta não se cadastra', true, null, false],
		['ligado, pessoa liberada entra', true, buildUser({ loginAllowedAt: new Date() }), true],
		['ligado, admin entra', true, buildUser({ role: 'ADMIN' }), true],
		[
			'conta banida não entra, nem liberada ou admin',
			false,
			buildUser({ bannedAt: new Date(), loginAllowedAt: new Date(), role: 'ADMIN' }),
			false,
		],
	])('%s', async (_case, flag, user, expected) => {
		await expect(canSignIn(user, prismaWith(flag))).resolves.toBe(expected)
	})

	it('a recusa tem código próprio', async () => {
		const error = await assertCanSignIn(null, prismaWith(true)).catch((reason: unknown) => reason)
		expect(error).toBeInstanceOf(ForbiddenError)
		expect(error).toMatchObject({ code: 'LOGIN_RESTRICTED' })
	})

	it('conta banida recebe o link do recurso, e só ele', async () => {
		const error = await assertCanSignIn(buildUser({ bannedAt: new Date() }), prismaWith(undefined)).catch(
			(reason: unknown) => reason
		)
		expect(error).toMatchObject({ code: 'ACCOUNT_BANNED', data: { appealToken: expect.any(String) } })
		const { appealToken } = (error as ForbiddenError).data as { appealToken: string }
		await expect(verifyAppealToken(appealToken)).resolves.toEqual({ contentType: 'account', contentId: 'user-1' })
	})

	it('falha fechada: sem ler a flag, ninguém entra', async () => {
		const prisma = { featureFlag: { findFirst: jest.fn().mockRejectedValue(new Error('down')) } } as never
		await expect(canSignIn(null, prisma)).rejects.toThrow()
	})

	it('senha errada não revela que a conta está fora da lista; senha certa recusa sem criar sessão', async () => {
		const activeSession = { create: jest.fn() }
		const user = buildUser({ passwordHash: await hashPassword('Senha#Forte123') })
		mockPrismaRuntime({
			activeSession,
			featureFlag: { findFirst: jest.fn().mockResolvedValue({ value: true }) },
			user: { findFirst: jest.fn().mockResolvedValue(user), findUnique: jest.fn().mockResolvedValue(user) },
		})
		const login = (password: string) => new LoginUser().run({ identifier: user.email, password })

		await expect(login('errada')).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
		await expect(login('Senha#Forte123')).rejects.toMatchObject({ code: 'LOGIN_RESTRICTED' })
		expect(activeSession.create).not.toHaveBeenCalled()
	})

	it('cadastro fica fechado', async () => {
		const create = jest.fn()
		mockPrismaRuntime({
			featureFlag: { findFirst: jest.fn().mockResolvedValue({ value: true }) },
			user: { create },
		})
		await expect(
			new RegisterUser().run({
				nickname: 'nova',
				email: 'nova@example.com',
				password: 'Senha#Forte123',
				passwordConfirmation: 'Senha#Forte123',
				birthDate: '1990-01-01',
				acceptedTerms: true,
				acceptedPrivacy: true,
			})
		).rejects.toMatchObject({ code: 'LOGIN_RESTRICTED' })
		expect(create).not.toHaveBeenCalled()
	})
})
