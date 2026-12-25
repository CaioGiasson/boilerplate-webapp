import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import BillingController from '@/controllers/Billing/Billing.controller'

export async function POST(request: NextRequest) {
	return BillingController.refreshSubscription(request, getDependencies())
}
