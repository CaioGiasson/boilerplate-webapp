import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import { requireAuth } from '@/middleware/auth.middleware'
import { assertBillingRateLimit } from '@/middleware/rateLimit.middleware'
import type RefreshPurchase from '@/useCases/refreshPurchase.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { refreshPurchaseUseCase: RefreshPurchase }

export default async function refreshPurchaseRoute(
	request: NextRequest,
	dependencies: Dependencies,
	purchaseId: string
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertBillingRateLimit(session.userId)
		const result = await dependencies.refreshPurchaseUseCase.run({ userId: session.userId, purchaseId })
		return NextResponse.json(ApiPresenter.success('Purchase checked', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
