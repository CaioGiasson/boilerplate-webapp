import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import BillingController from '@/controllers/Billing/Billing.controller'

type RouteContext = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, context: RouteContext) {
	return BillingController.refundPurchase(request, getDependencies(), (await context.params).id)
}
