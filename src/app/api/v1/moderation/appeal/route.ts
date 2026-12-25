import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import ModerationController from '@/controllers/Moderation/Moderation.controller'

export async function GET(request: NextRequest) {
	return ModerationController.getAppeal(request, getDependencies())
}

export async function POST(request: NextRequest) {
	return ModerationController.appeal(request, getDependencies())
}
