import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import ApiPresenter from '@/utils/Api.presenter'
import { ValidationError } from '@/errors'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import { assertAuthRateLimit } from '@/middleware/rateLimit.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { PASSWORD_MAX_LENGTH } from '@/utils/passwordPolicy'
import { resolveRequestLocale } from '@/utils/requestLocale'
import type UnlinkGoogleAccount from '@/useCases/unlinkGoogleAccount.usecase'

type Dependencies = { unlinkGoogleAccountUseCase: UnlinkGoogleAccount }

const bodySchema = z.object({ password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })

export default function unlinkGoogleRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)
		assertAuthRateLimit(request, `google-unlink:${session.userId}`)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')

		const result = await dependencies.unlinkGoogleAccountUseCase.run({
			userId: session.userId,
			password: parsed.data.password,
			locale: resolveRequestLocale(request),
		})
		return NextResponse.json(ApiPresenter.success('Google unlinked', result), { status: 200 })
	})
}
