import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import ModerationController from '@/controllers/Moderation/Moderation.controller'

export async function POST(request: NextRequest) {
	return ModerationController.decide(request, getDependencies())
}
