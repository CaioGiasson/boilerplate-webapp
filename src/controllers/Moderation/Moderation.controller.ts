import { NextRequest, NextResponse } from 'next/server'
import type AppealModeration from '@/useCases/appealModeration.usecase'
import type DecideModeration from '@/useCases/decideModeration.usecase'
import type GetModerationAppeal from '@/useCases/getModerationAppeal.usecase'
import type GetModerationCase from '@/useCases/getModerationCase.usecase'
import type ListModerationCases from '@/useCases/listModerationCases.usecase'
import type ReportContent from '@/useCases/reportContent.usecase'
import appealRoute from './routes/appeal.route'
import decideRoute from './routes/decide.route'
import getAppealRoute from './routes/getAppeal.route'
import getCaseRoute from './routes/getCase.route'
import listCasesRoute from './routes/listCases.route'
import reportRoute from './routes/report.route'

type Dependencies = {
	reportContentUseCase: ReportContent
	listModerationCasesUseCase: ListModerationCases
	getModerationCaseUseCase: GetModerationCase
	decideModerationUseCase: DecideModeration
	getModerationAppealUseCase: GetModerationAppeal
	appealModerationUseCase: AppealModeration
}

export default class ModerationController {
	static report(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return reportRoute(request, dependencies)
	}

	static listCases(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return listCasesRoute(request, dependencies)
	}

	static getCase(request: NextRequest, dependencies: Dependencies, caseId: string): Promise<NextResponse> {
		return getCaseRoute(request, dependencies, caseId)
	}

	static decide(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return decideRoute(request, dependencies)
	}

	static getAppeal(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return getAppealRoute(request, dependencies)
	}

	static appeal(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return appealRoute(request, dependencies)
	}
}
