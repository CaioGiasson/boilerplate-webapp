import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import { requireAuth } from '@/middleware/auth.middleware'
import type ListPurchases from '@/useCases/listPurchases.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { parsePageQuery } from '@/utils/pagination'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { listPurchasesUseCase: ListPurchases }

export default async function listPurchasesRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		const session = await requireAuth(request, getPrismaClient())
		const { cursor, limit, order } = parsePageQuery(request.nextUrl.searchParams)
		const result = await dependencies.listPurchasesUseCase.run({ userId: session.userId, cursor, limit, order })
		return NextResponse.json(ApiPresenter.success('Purchases listed', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
