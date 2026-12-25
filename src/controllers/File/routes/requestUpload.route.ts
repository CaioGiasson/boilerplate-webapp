import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { getPrismaClient } from '@/managers/Db.manager'
import type RequestFileUpload from '@/useCases/requestFileUpload.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { ValidationError } from '@/errors'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'
import { requireAuth } from '@/middleware/auth.middleware'
import { assertFileUploadRateLimit } from '@/middleware/rateLimit.middleware'
import { assertSameOrigin } from '@/utils/csrfOrigin'

type Dependencies = {
	requestFileUploadUseCase: RequestFileUpload
}

const bodySchema = z.object({ mimeType: z.string().min(1), sizeBytes: z.number().int().positive() })

export default async function requestUploadRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const session = await requireAuth(request, getPrismaClient())
		assertFileUploadRateLimit(session.userId)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) {
			throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')
		}

		const upload = await dependencies.requestFileUploadUseCase.run({ userId: session.userId, ...parsed.data })

		return NextResponse.json(ApiPresenter.success('Upload authorized', { upload }), { status: 201 })
	})
}
