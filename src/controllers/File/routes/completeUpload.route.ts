import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import type CompleteFileUpload from '@/useCases/completeFileUpload.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { handleRoute } from '@/utils/routeHandler'
import { requireAuth } from '@/middleware/auth.middleware'
import { assertFileUploadRateLimit } from '@/middleware/rateLimit.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'

type Dependencies = {
	completeFileUploadUseCase: CompleteFileUpload
}

export default async function completeUploadRoute(
	request: NextRequest,
	dependencies: Dependencies,
	fileId: string
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertFileUploadRateLimit(session.userId)

		const file = await dependencies.completeFileUploadUseCase.run({ userId: session.userId, fileId })

		return NextResponse.json(ApiPresenter.success('File uploaded', { file }), { status: 200 })
	})
}
