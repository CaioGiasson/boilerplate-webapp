import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import LinkGoogleAccount from '@/useCases/linkGoogleAccount.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { ValidationError } from '@/errors'
import { describeDevice } from '@/utils/deviceName'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'
import { assertAuthRateLimit, assertTwoFactorUserRateLimit } from '@/middleware/rateLimit.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import {
	clearGoogleOAuthPendingCookie,
	readGoogleOAuthPendingCookie,
	verifyGoogleOAuthPendingToken,
} from '@/utils/googleOAuthCookies'
import { applyDeviceCookie, applySessionCookie, readDeviceCookieValue } from '@/utils/session'
import { PASSWORD_MAX_LENGTH } from '@/utils/passwordPolicy'
import { resolveRequestLocale } from '@/utils/requestLocale'

type Dependencies = {
	linkGoogleAccountUseCase: LinkGoogleAccount
}

const bodySchema = z.object({
	password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
	code: z.string().min(1).max(10).optional(),
	recoveryCode: z.string().min(1).max(32).optional(),
})

export default async function linkGoogleAccountRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		assertAuthRateLimit(request, 'google-link')

		const body = await parseJsonBodyUnknown(request)
		const parsed = bodySchema.safeParse(body)
		if (!parsed.success) {
			throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')
		}

		const pendingCookie = readGoogleOAuthPendingCookie(request.cookies)
		if (parsed.data.code || parsed.data.recoveryCode) {
			const pending = await verifyGoogleOAuthPendingToken(pendingCookie ?? '').catch(() => null)
			if (pending?.userId) assertTwoFactorUserRateLimit(pending.userId)
		}

		const result = await dependencies.linkGoogleAccountUseCase.run({
			...parsed.data,
			pendingCookie,
			deviceCookie: readDeviceCookieValue(request.cookies),
			deviceName: describeDevice(request.headers.get('user-agent')),
			locale: resolveRequestLocale(request),
		})

		const response = NextResponse.json(
			ApiPresenter.success('Google account linked', {
				user: result.user,
				returnUrl: result.returnUrl,
			}),
			{ status: 200 }
		)
		applySessionCookie(response.cookies, result.token, result.ttlSeconds, request)
		applyDeviceCookie(response.cookies, result.device, request)
		clearGoogleOAuthPendingCookie(response.cookies, request)
		return response
	})
}
