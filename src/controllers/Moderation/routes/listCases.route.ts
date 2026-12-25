import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { ValidationError } from '@/errors'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import type ListModerationCases from '@/useCases/listModerationCases.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { parsePageQuery } from '@/utils/pagination'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { listModerationCasesUseCase: ListModerationCases }

const queueSchema = z.enum(['pending', 'removed', 'all']).default('pending')

export default async function listCasesRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)

		const params = request.nextUrl.searchParams
		const queue = queueSchema.safeParse(params.get('queue') ?? undefined)
		if (!queue.success) throw new ValidationError('queue is invalid')
		const { cursor, limit, order } = parsePageQuery(params)

		const result = await dependencies.listModerationCasesUseCase.run({
			callerId: session.userId,
			queue: queue.data,
			cursor,
			limit,
			order,
		})
		return NextResponse.json(ApiPresenter.success('Cases listed', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
