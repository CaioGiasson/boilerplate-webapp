import { NextRequest, NextResponse } from 'next/server'
import type SummarizeText from '@/useCases/summarizeText.usecase'
import summarizeRoute from './routes/summarize.route'

type Dependencies = {
	summarizeTextUseCase: SummarizeText
}

export default class AiController {
	static summarize(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return summarizeRoute(request, dependencies)
	}
}
