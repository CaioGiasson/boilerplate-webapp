import { NextRequest, NextResponse } from 'next/server'
import HandleGoogleOAuthCallback from '@/useCases/handleGoogleOAuthCallback.usecase'
import { describeDevice } from '@/utils/deviceName'
import { handleRoute } from '@/utils/routeHandler'
import { assertAuthRateLimit } from '@/middleware/rateLimit.middleware'
import {
	applyGoogleOAuthPendingCookie,
	clearGoogleOAuthStateCookie,
	readGoogleOAuthStateCookie,
} from '@/utils/googleOAuthCookies'
import { getPublicOrigin } from '@/utils/publicOrigin'
import { applyDeviceCookie, applySessionCookie, readDeviceCookieValue } from '@/utils/session'
import { resolveRequestLocale } from '@/utils/requestLocale'

type Dependencies = {
	handleGoogleOAuthCallbackUseCase: HandleGoogleOAuthCallback
}

export default async function googleCallbackRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertAuthRateLimit(request, 'google-callback')

		const code = request.nextUrl.searchParams.get('code')
		const state = request.nextUrl.searchParams.get('state')
		const result = await dependencies.handleGoogleOAuthCallbackUseCase.run({
			code,
			state,
			stateCookie: readGoogleOAuthStateCookie(request.cookies),
			deviceCookie: readDeviceCookieValue(request.cookies),
			deviceName: describeDevice(request.headers.get('user-agent')),
			locale: resolveRequestLocale(request),
		})

		const redirectUrl = new URL(result.redirectPath, getPublicOrigin(request))
		const response = NextResponse.redirect(redirectUrl, { status: 302 })
		clearGoogleOAuthStateCookie(response.cookies, request)

		if (result.kind === 'session' || result.kind === 'deletion_decision') {
			applySessionCookie(response.cookies, result.token, result.ttlSeconds, request)
			applyDeviceCookie(response.cookies, result.device, request)
			return response
		}

		if (result.kind === 'password_login') return response

		applyGoogleOAuthPendingCookie(response.cookies, result.pendingToken, request)
		return response
	})
}
