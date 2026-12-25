import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import { requireAuth } from '@/middleware/auth.middleware'
import type GetSubscription from '@/useCases/getSubscription.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { getSubscriptionUseCase: GetSubscription }

export default async function getSubscriptionRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		const session = await requireAuth(request, getPrismaClient())
		const subscription = await dependencies.getSubscriptionUseCase.run({ userId: session.userId })
		return NextResponse.json(ApiPresenter.success('Subscription', { subscription }), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
