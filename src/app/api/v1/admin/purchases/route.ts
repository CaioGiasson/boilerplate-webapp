import { NextRequest } from 'next/server'
import { getDependencies } from '@/container/dependencies'
import BillingController from '@/controllers/Billing/Billing.controller'

export async function GET(request: NextRequest) {
	return BillingController.listAdminPurchases(request, getDependencies())
}
