import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import ModerationController from '@/controllers/Moderation/Moderation.controller'

type RouteContext = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, context: RouteContext) {
	return ModerationController.getCase(request, getDependencies(), (await context.params).id)
}
