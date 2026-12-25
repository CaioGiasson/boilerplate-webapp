import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { DECISION_REASON_MAX_LENGTH, MODERATED_CONTENT_TYPES, MODERATION_DECISIONS } from '@/constants/moderation'
import { ValidationError } from '@/errors'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import type DecideModeration from '@/useCases/decideModeration.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'

type Dependencies = { decideModerationUseCase: DecideModeration }

const bodySchema = z.object({
	contentType: z.enum(MODERATED_CONTENT_TYPES),
	contentId: z.string().min(1).max(64),
	decision: z.enum(MODERATION_DECISIONS),
	reason: z.string().trim().min(1).max(DECISION_REASON_MAX_LENGTH),
	seenAt: z.string().datetime().optional(),
})

export default async function decideRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')
		const { seenAt, ...input } = parsed.data

		const result = await dependencies.decideModerationUseCase.run({
			...input,
			adminId: session.userId,
			seenAt: seenAt ? new Date(seenAt) : undefined,
		})
		return NextResponse.json(ApiPresenter.success('Decision saved', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
