import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { AI_MAX_INPUT_CHARS } from '@/constants/ai'
import { ValidationError } from '@/errors'
import { getPrismaClient } from '@/managers/Db.manager'
import { requireAuth } from '@/middleware/auth.middleware'
import { assertAiRateLimit } from '@/middleware/rateLimit.middleware'
import type SummarizeText from '@/useCases/summarizeText.usecase'
import { assertSameOrigin } from '@/utils/csrfOrigin'
import { eventStreamResponse } from '@/utils/eventStreamResponse'
import { handleRoute, parseJsonBodyUnknown } from '@/utils/routeHandler'

type Dependencies = {
	summarizeTextUseCase: SummarizeText
}

const bodySchema = z.object({
	text: z.string().trim().min(1, 'Text is required').max(AI_MAX_INPUT_CHARS),
})

/** Eventos: `delta` (`{ text }`) a cada trecho e `done` (`{ summary }`), que substitui o que foi mostrado. */
export default async function summarizeRoute(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
	return handleRoute(async () => {
		assertSameOrigin(request)
		const { userId } = await requireAuth(request, getPrismaClient())
		assertAiRateLimit(userId)

		const parsed = bodySchema.safeParse(await parseJsonBodyUnknown(request))
		if (!parsed.success) {
			throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid body')
		}

		return eventStreamResponse(request, ({ send, signal }) =>
			dependencies.summarizeTextUseCase.run({
				userId,
				text: parsed.data.text,
				stream: { signal, onText: (text) => send('delta', { text }) },
			})
		)
	})
}
