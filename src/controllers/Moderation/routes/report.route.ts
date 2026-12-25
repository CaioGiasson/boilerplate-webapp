import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { MODERATED_CONTENT_TYPES, REPORT_DETAILS_MAX_LENGTH, REPORT_REASONS } from '@/constants/moderation'
import { ValidationError } from '@/errors'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import { assertReportRateLimit } from '@/middleware/rateLimit.middleware'
import type ReportContent from '@/useCases/reportContent.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'

type Dependencies = { reportContentUseCase: ReportContent }

const bodySchema = z.object({
	contentType: z.enum(MODERATED_CONTENT_TYPES),
	contentId: z.string().min(1).max(64),
	reason: z.enum(REPORT_REASONS),
	details: z.string().max(REPORT_DETAILS_MAX_LENGTH).optional(),
})

export default async function reportRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)
		assertReportRateLimit(session.userId)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')

		const result = await dependencies.reportContentUseCase.run({ reporterId: session.userId, ...parsed.data })
		return NextResponse.json(ApiPresenter.success('Report received', result), { status: 201 })
	})
}
