import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import type ListAdminPurchases from '@/useCases/listAdminPurchases.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { parsePageQuery } from '@/utils/pagination'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { listAdminPurchasesUseCase: ListAdminPurchases }

export default async function listAdminPurchasesRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)
		const { cursor, limit, order } = parsePageQuery(request.nextUrl.searchParams)
		const result = await dependencies.listAdminPurchasesUseCase.run({
			callerId: session.userId,
			cursor,
			limit,
			order,
		})
		return NextResponse.json(ApiPresenter.success('Purchases listed', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
