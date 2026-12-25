import { NextRequest, NextResponse } from 'next/server'
import { assertAuthRateLimit } from '@/middleware/rateLimit.middleware'
import type GetModerationAppeal from '@/useCases/getModerationAppeal.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { getModerationAppealUseCase: GetModerationAppeal }

/** Sem sessão: quem foi banido não entra. A credencial é o link assinado. */
export default async function getAppealRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertAuthRateLimit(request, 'appeal-view')
		const result = await dependencies.getModerationAppealUseCase.run({
			token: request.nextUrl.searchParams.get('token') ?? '',
		})
		return NextResponse.json(ApiPresenter.success('Decision found', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
