jest.mock('@/repositories/User.repository', () => ({ __esModule: true, default: jest.fn() }))
jest.mock('@/utils/password', () => ({ verifyPassword: jest.fn() }))

import { EMAIL_TEXTS } from '@/constants/emailTexts'
import UserRepository from '@/repositories/User.repository'
import UnlinkGoogleAccount from '@/useCases/unlinkGoogleAccount.usecase'
import { verifyPassword } from '@/utils/password'
import { buildUser } from '../factories'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'

describe('UnlinkGoogleAccount', () => {
	const unlinkGoogle = jest.fn()
	const auditCreate = jest.fn()
	const send = jest.fn()
	const run = () => new UnlinkGoogleAccount({ send }).run({ userId: 'user-1', password: 'Senha#123', locale: 'pt' })
	const linked = { passwordHash: 'hash', googleLinkedAt: new Date(), emailVerifiedAt: new Date() }

	const withUser = (overrides: Parameters<typeof buildUser>[0]) =>
		jest
			.mocked(UserRepository)
			.mockImplementation(
				() => ({ findById: jest.fn().mockResolvedValue(buildUser(overrides)), unlinkGoogle }) as never
			)

	beforeEach(() => {
		jest.clearAllMocks()
		jest.mocked(verifyPassword).mockResolvedValue(true)
		mockPrismaRuntime({ auditEvent: { create: auditCreate } })
	})

	it('com a senha certa desvincula, audita e avisa por e-mail', async () => {
		withUser(linked)

		await expect(run()).resolves.toEqual({ ok: true })
		expect(unlinkGoogle).toHaveBeenCalledWith('user-1')
		expect(auditCreate).toHaveBeenCalledWith({
			data: expect.objectContaining({ action: 'user.google_unlinked', targetUserId: 'user-1' }),
		})
		expect(send).toHaveBeenCalledWith(expect.objectContaining({ subject: EMAIL_TEXTS.pt.googleUnlinked.subject }))
	})

	it.each([
		['conta sem senha', { ...linked, passwordHash: null }, true, 'PASSWORD_REQUIRED'],
		['conta sem Google', { ...linked, googleLinkedAt: null }, true, 'GOOGLE_NOT_LINKED'],
		['senha errada', linked, false, 'UNAUTHORIZED'],
	])('recusa: %s', async (_case, user, validPassword, code) => {
		withUser(user)
		jest.mocked(verifyPassword).mockResolvedValue(validPassword)

		await expect(run()).rejects.toMatchObject({ code })
		expect(unlinkGoogle).not.toHaveBeenCalled()
		expect(send).not.toHaveBeenCalled()
	})
})
