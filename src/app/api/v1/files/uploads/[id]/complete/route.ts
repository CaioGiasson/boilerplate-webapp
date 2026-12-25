import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import FileController from '@/controllers/File/File.controller'

type RouteContext = {
	params: Promise<{ id: string }>
}

export async function POST(request: NextRequest, context: RouteContext) {
	const { id } = await context.params
	return FileController.completeUpload(request, getDependencies(), id)
}
