import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import LoginUser from '@/useCases/loginUser.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { ValidationError } from '@/errors'
import { describeDevice } from '@/utils/deviceName'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'
import { assertAuthRateLimit, rateLimitKeyPartFromBody } from '@/middleware/rateLimit.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { assertCaptcha } from '@/middleware/captcha.middleware'
import type { CaptchaPort } from '@/services/Captcha/captcha.port'
import { readDeviceCookieValue } from '@/utils/session'
import { PASSWORD_MAX_LENGTH } from '@/utils/passwordPolicy'
import { respondWithCompletedLogin } from './loginResponse'
import { resolveRequestLocale } from '@/utils/requestLocale'

type Dependencies = {
	loginUserUseCase: LoginUser
	captchaService: CaptchaPort
}

const bodySchema = z.object({
	identifier: z.string().min(1),
	password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
})

export default async function loginRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const body = await parseJsonBodyUnknown(request)
		assertAuthRateLimit(request, rateLimitKeyPartFromBody(body, ['identifier']))

		const parsed = bodySchema.safeParse(body)

		if (!parsed.success) {
			throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')
		}
		await assertCaptcha(request, dependencies.captchaService, body, 'login')

		const result = await dependencies.loginUserUseCase.run({
			...parsed.data,
			deviceCookie: readDeviceCookieValue(request.cookies),
			deviceName: describeDevice(request.headers.get('user-agent')),
			locale: resolveRequestLocale(request),
		})

		if (result.kind === 'two_factor_required') {
			// Sem cookie de sessão: a sessão só nasce depois do segundo fator.
			return NextResponse.json(
				ApiPresenter.success('Two-factor code required', {
					twoFactorRequired: true,
					challengeToken: result.challengeToken,
				}),
				{ status: 200, headers: { 'Cache-Control': 'no-store' } }
			)
		}

		return respondWithCompletedLogin(request, result)
	})
}
