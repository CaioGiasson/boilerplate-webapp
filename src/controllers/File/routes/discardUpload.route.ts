import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import type DiscardFileUpload from '@/useCases/discardFileUpload.usecase'
import { handleRoute } from '@/utils/routeHandler'
import { requireAuth } from '@/middleware/auth.middleware'
import { assertFileUploadRateLimit } from '@/middleware/rateLimit.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'

type Dependencies = {
	discardFileUploadUseCase: DiscardFileUpload
}

export default async function discardUploadRoute(
	request: NextRequest,
	dependencies: Dependencies,
	fileId: string
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertFileUploadRateLimit(session.userId)

		await dependencies.discardFileUploadUseCase.run({ userId: session.userId, fileId })

		return new NextResponse(null, { status: 204 })
	})
}
