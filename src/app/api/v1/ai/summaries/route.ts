import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import AiController from '@/controllers/Ai/Ai.controller'

export async function POST(request: NextRequest) {
	return AiController.summarize(request, getDependencies())
}
