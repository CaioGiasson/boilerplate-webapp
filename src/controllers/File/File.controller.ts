import { NextRequest, NextResponse } from 'next/server'
import requestUploadRoute from './routes/requestUpload.route'
import completeUploadRoute from './routes/completeUpload.route'
import type RequestFileUpload from '@/useCases/requestFileUpload.usecase'
import type CompleteFileUpload from '@/useCases/completeFileUpload.usecase'

type Dependencies = {
	requestFileUploadUseCase: RequestFileUpload
	completeFileUploadUseCase: CompleteFileUpload
}

export default class FileController {
	static requestUpload(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return requestUploadRoute(request, dependencies)
	}

	static completeUpload(request: NextRequest, dependencies: Dependencies, fileId: string): Promise<NextResponse> {
		return completeUploadRoute(request, dependencies, fileId)
	}
}
