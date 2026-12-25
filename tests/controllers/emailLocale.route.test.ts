import { NextRequest } from 'next/server'
import googleCallbackRoute from '@/controllers/Auth/routes/googleCallback.route'
import completeGoogleRegistrationRoute from '@/controllers/Auth/routes/completeGoogleRegistration.route'
import linkGoogleAccountRoute from '@/controllers/Auth/routes/linkGoogleAccount.route'
import loginRoute from '@/controllers/Auth/routes/login.route'
import verifyTwoFactorRoute from '@/controllers/Auth/routes/verifyTwoFactor.route'
import { resetAuthRateLimitStoreForTests } from '@/middleware/rateLimit.middleware'

type Route = (request: NextRequest, dependencies: never) => Promise<unknown>

const registration = { birthDate: '1990-01-15', acceptedTerms: true, acceptedPrivacy: true }

/** Só importa o que chega ao use case; a resposta de cada rota tem teste próprio. */
async function localeReceived(route: unknown, body: object | null, language: string): Promise<unknown> {
	const run = jest.fn().mockRejectedValue(new Error('stop'))
	const useCase = { run }
	await (route as Route)(
		new NextRequest('http://localhost/api?code=c&state=s', {
			method: body ? 'POST' : 'GET',
			headers: { 'accept-language': language },
			body: body && JSON.stringify(body),
		}),
		{
			loginUserUseCase: useCase,
			verifyTwoFactorLoginUseCase: useCase,
			handleGoogleOAuthCallbackUseCase: useCase,
			linkGoogleAccountUseCase: useCase,
			completeGoogleRegistrationUseCase: useCase,
			captchaService: { isEnabled: () => false, verify: jest.fn() },
		} as never
	)
	expect(run).toHaveBeenCalledTimes(1)
	return run.mock.calls[0][0].locale
}

beforeEach(resetAuthRateLimitStoreForTests)

it.each([
	['login', loginRoute, { identifier: 'alice', password: 'secret' }],
	['2FA', verifyTwoFactorRoute, { challengeToken: 'challenge', code: '123456' }],
	['volta do Google', googleCallbackRoute, null],
	['vínculo do Google', linkGoogleAccountRoute, { password: 'secret' }],
	['cadastro pelo Google', completeGoogleRegistrationRoute, registration],
])('%s: o idioma do navegador chega ao use case', async (_name, route, body) => {
	expect(await localeReceived(route, body, 'es-AR,es;q=0.9')).toBe('es')
})

it('cadastro pelo Google: o idioma da tela vence o do navegador', async () => {
	expect(await localeReceived(completeGoogleRegistrationRoute, { ...registration, locale: 'en' }, 'es')).toBe('en')
})
