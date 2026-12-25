import { NextRequest, NextResponse } from 'next/server'
import LogoutUser from '@/useCases/logoutUser.usecase'
import { UnauthorizedError } from '@/errors'
import { handleRoute } from '@/utils/routeHandler'
import { readSessionTokenFromRequest } from '@/middleware/auth.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { clearSessionCookies, isImpersonationSession, verifySessionToken } from '@/utils/session'

type Dependencies = {
	logoutUserUseCase: LogoutUser
}

async function isImpersonationToken(token: string): Promise<boolean> {
	try {
		return isImpersonationSession(await verifySessionToken(token))
	} catch {
		return false
	}
}

export default async function logoutRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const token = readSessionTokenFromRequest(request)
		const impersonating = token ? await isImpersonationToken(token) : false
		if (token) {
			try {
				await dependencies.logoutUserUseCase.run({ token })
			} catch (error: unknown) {
				// Token inválido só perde o cookie. Outra falha não encerrou a sessão, e o cliente precisa saber.
				if (!(error instanceof UnauthorizedError)) throw error
			}
		}

		const response = new NextResponse(null, { status: 204 })
		clearSessionCookies(response.cookies, request, { keepDevice: impersonating })
		return response
	})
}
