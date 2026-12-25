import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { ValidationError } from '@/errors'
import { getPrismaClient } from '@/managers/Db.manager'
import { assertNotImpersonation, requireAuth } from '@/middleware/auth.middleware'
import type RefundPurchase from '@/useCases/refundPurchase.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'

type Dependencies = { refundPurchaseUseCase: RefundPurchase }

const bodySchema = z.object({
	amountCents: z.number().int().positive(),
	seenRefundedCents: z.number().int().min(0),
	requestId: z.string().uuid(),
})

export default async function refundPurchaseRoute(
	request: NextRequest,
	dependencies: Dependencies,
	purchaseId: string
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertNotImpersonation(session)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')

		const result = await dependencies.refundPurchaseUseCase.run({
			...parsed.data,
			adminId: session.userId,
			purchaseId,
		})
		return NextResponse.json(ApiPresenter.success('Purchase refunded', result), {
			headers: { 'Cache-Control': 'no-store' },
		})
	})
}
