import { signGoogleOAuthPendingToken, verifyGoogleOAuthPendingToken } from '@/utils/googleOAuthCookies'

const claims = {
	flow: 'register' as const,
	email: 'ada@example.com',
	googleSub: 'google-sub',
	userId: null,
	name: null,
	picture: null,
	emailVerified: true,
	returnUrl: '/',
}

const previousSecret = process.env.JWT_SECRET

beforeAll(() => {
	process.env.JWT_SECRET = 'a-strong-secret-with-more-than-32-chars!!'
})

afterAll(() => {
	process.env.JWT_SECRET = previousSecret
})

it('devolve o identificador da conta Google', async () => {
	const token = await signGoogleOAuthPendingToken(claims as never)
	await expect(verifyGoogleOAuthPendingToken(token)).resolves.toMatchObject({ googleSub: 'google-sub' })
})

it('recusa o token sem o identificador (emitido por versão anterior)', async () => {
	const token = await signGoogleOAuthPendingToken({ ...claims, googleSub: undefined } as never)
	await expect(verifyGoogleOAuthPendingToken(token)).rejects.toMatchObject({ statusCode: 401 })
})
