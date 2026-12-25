import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { APPEAL_TEXT_MAX_LENGTH } from '@/constants/moderation'
import { ValidationError } from '@/errors'
import { assertAuthRateLimit } from '@/middleware/rateLimit.middleware'
import type AppealModeration from '@/useCases/appealModeration.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'

type Dependencies = { appealModerationUseCase: AppealModeration }

const bodySchema = z.object({
	token: z.string().min(1).max(2000),
	text: z.string().trim().min(1).max(APPEAL_TEXT_MAX_LENGTH),
})

/** Sem sessão: quem foi banido não entra. A credencial é o link assinado. */
export default async function appealRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		assertAuthRateLimit(request, 'appeal')
		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')

		const result = await dependencies.appealModerationUseCase.run(parsed.data)
		return NextResponse.json(ApiPresenter.success('Appeal received', result), { status: 201 })
	})
}
