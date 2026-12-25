import { NextRequest } from 'next/server'
import googleCallbackRoute from '@/controllers/Auth/routes/googleCallback.route'
import type HandleGoogleOAuthCallback from '@/useCases/handleGoogleOAuthCallback.usecase'

function callback(headers: Record<string, string> = {}) {
	const run = jest.fn().mockResolvedValue({ kind: 'pending', pendingToken: 'token', redirectPath: '/pt/cadastro' })
	const request = new NextRequest('http://0.0.0.0:3000/api/v1/auth/google/callback?code=c&state=s', { headers })
	return googleCallbackRoute(request, {
		handleGoogleOAuthCallbackUseCase: { run } as unknown as HandleGoogleOAuthCallback,
	})
}

describe('googleCallbackRoute', () => {
	const originalBaseUrl = process.env.APP_BASE_URL

	beforeEach(() => {
		process.env.APP_BASE_URL = 'https://app.example.com'
	})

	afterAll(() => {
		if (originalBaseUrl === undefined) delete process.env.APP_BASE_URL
		else process.env.APP_BASE_URL = originalBaseUrl
	})

	it('redireciona para a origem pública, não para o endereço interno do servidor', async () => {
		const response = await callback()
		expect(response.headers.get('location')).toBe('https://app.example.com/pt/cadastro')
	})

	it('x-forwarded-host forjado não muda o destino', async () => {
		const response = await callback({ 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' })
		expect(response.headers.get('location')).toBe('https://app.example.com/pt/cadastro')
	})
})
