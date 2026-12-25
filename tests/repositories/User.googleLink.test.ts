import UserRepository from '@/repositories/User.repository'
import { buildUser } from '../factories'

function repository() {
	const update = jest.fn().mockResolvedValue(buildUser())
	const user = { update, findFirst: jest.fn().mockResolvedValue(buildUser()) }
	return { users: new UserRepository({ user } as never), data: () => update.mock.calls[0][0].data }
}

it('trocar o e-mail desfaz o vínculo com o Google, mas não esquece que a pessoa desvinculou', async () => {
	const { users, data } = repository()
	await users.applyPendingEmail('user-1', 'new@example.com')

	expect(data()).toMatchObject({ googleLinkedAt: null, googleSub: null })
	expect(data()).not.toHaveProperty('googleUnlinkedAt')
})

it.each([true, false])(
	'redefinir a senha só mexe no Google e no e-mail se confirmsEmail (%s)',
	async (confirmsEmail) => {
		const { users, data } = repository()
		await users.updatePasswordClearingEmailChallenge('user-1', 'hash', confirmsEmail)

		expect('googleSub' in data()).toBe(confirmsEmail)
		expect('emailVerifiedAt' in data()).toBe(confirmsEmail)
	}
)
