import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import FileController from '@/controllers/File/File.controller'

export async function POST(request: NextRequest) {
	return FileController.requestUpload(request, getDependencies())
}
