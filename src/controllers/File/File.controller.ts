import { NextRequest, NextResponse } from 'next/server'
import requestUploadRoute from './routes/requestUpload.route'
import completeUploadRoute from './routes/completeUpload.route'
import discardUploadRoute from './routes/discardUpload.route'
import type DiscardFileUpload from '@/useCases/discardFileUpload.usecase'
import type RequestFileUpload from '@/useCases/requestFileUpload.usecase'
import type CompleteFileUpload from '@/useCases/completeFileUpload.usecase'

type Dependencies = {
	requestFileUploadUseCase: RequestFileUpload
	completeFileUploadUseCase: CompleteFileUpload
	discardFileUploadUseCase: DiscardFileUpload
}

export default class FileController {
	static requestUpload(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return requestUploadRoute(request, dependencies)
	}

	static completeUpload(request: NextRequest, dependencies: Dependencies, fileId: string): Promise<NextResponse> {
		return completeUploadRoute(request, dependencies, fileId)
	}

	static discardUpload(request: NextRequest, dependencies: Dependencies, fileId: string): Promise<NextResponse> {
		return discardUploadRoute(request, dependencies, fileId)
	}
}
