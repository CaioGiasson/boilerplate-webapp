import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import { requireAuth } from '@/middleware/auth.middleware'
import { assertBillingRateLimit } from '@/middleware/rateLimit.middleware'
import type GetSubscription from '@/useCases/getSubscription.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { getSubscriptionUseCase: GetSubscription }

export default async function refreshSubscriptionRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertBillingRateLimit(session.userId)
		const subscription = await dependencies.getSubscriptionUseCase.run({ userId: session.userId, refresh: true })
		return NextResponse.json(ApiPresenter.success('Subscription checked', { subscription }), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
