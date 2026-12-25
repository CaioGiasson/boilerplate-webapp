import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import type GetModerationCase from '@/useCases/getModerationCase.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { getModerationCaseUseCase: GetModerationCase }

export default async function getCaseRoute(
	request: NextRequest,
	dependencies: Dependencies,
	caseId: string
): Promise<NextResponse> {
	return handleRoute(async () => {
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)
		const result = await dependencies.getModerationCaseUseCase.run({ callerId: session.userId, caseId })
		return NextResponse.json(ApiPresenter.success('Case found', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
