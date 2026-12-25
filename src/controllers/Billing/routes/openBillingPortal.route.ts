import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { locales } from '@/constants/texts'
import { ValidationError } from '@/errors'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import { assertBillingRateLimit } from '@/middleware/rateLimit.middleware'
import type OpenBillingPortal from '@/useCases/openBillingPortal.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { resolveRequestLocale } from '@/utils/requestLocale'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'

type Dependencies = { openBillingPortalUseCase: OpenBillingPortal }

const bodySchema = z.object({
	locale: z.enum(locales).optional(),
})

export default async function openBillingPortalRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)
		assertBillingRateLimit(session.userId)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')

		const result = await dependencies.openBillingPortalUseCase.run({
			...parsed.data,
			userId: session.userId,
			locale: resolveRequestLocale(request, parsed.data.locale),
		})
		return NextResponse.json(ApiPresenter.success('Portal opened', result), {
			status: 201,
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
