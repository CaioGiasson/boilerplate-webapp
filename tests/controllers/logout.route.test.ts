import { NextRequest } from 'next/server'
import logoutRoute from '@/controllers/Auth/routes/logout.route'
import { ConcurrentWriteError, UnauthorizedError } from '@/errors'
import type LogoutUser from '@/useCases/logoutUser.usecase'
import { HTTP_SESSION_COOKIE_NAME } from '@/utils/session'

function logout(run: jest.Mock) {
	const request = new NextRequest('http://localhost:3000/api/v1/auth/logout', {
		method: 'POST',
		headers: {
			origin: 'http://localhost:3000',
			host: 'localhost:3000',
			cookie: `${HTTP_SESSION_COOKIE_NAME}=token`,
		},
	})
	return logoutRoute(request, { logoutUserUseCase: { run } as unknown as LogoutUser })
}

describe('logoutRoute', () => {
	it('token inválido responde 204 e limpa o cookie', async () => {
		const response = await logout(jest.fn().mockRejectedValue(new UnauthorizedError('Invalid session token')))
		expect(response.status).toBe(204)
		expect(response.cookies.get(HTTP_SESSION_COOKIE_NAME)?.value).toBe('')
	})

	it('se a sessão não foi encerrada, não responde sucesso nem apaga o cookie', async () => {
		const response = await logout(jest.fn().mockRejectedValue(new ConcurrentWriteError()))
		expect(response.status).toBe(409)
		expect(response.cookies.get(HTTP_SESSION_COOKIE_NAME)).toBeUndefined()
	})
})
