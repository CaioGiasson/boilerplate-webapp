import { NextRequest, NextResponse } from 'next/server'
import type ListAdminPurchases from '@/useCases/listAdminPurchases.usecase'
import type ListPurchases from '@/useCases/listPurchases.usecase'
import type ProcessBillingWebhook from '@/useCases/processBillingWebhook.usecase'
import type RefreshPurchase from '@/useCases/refreshPurchase.usecase'
import type RefundPurchase from '@/useCases/refundPurchase.usecase'
import type StartCheckout from '@/useCases/startCheckout.usecase'
import listAdminPurchasesRoute from './routes/listAdminPurchases.route'
import listPurchasesRoute from './routes/listPurchases.route'
import refreshPurchaseRoute from './routes/refreshPurchase.route'
import refundPurchaseRoute from './routes/refundPurchase.route'
import startCheckoutRoute from './routes/startCheckout.route'
import billingWebhookRoute from './routes/webhook.route'

type Dependencies = {
	startCheckoutUseCase: StartCheckout
	refreshPurchaseUseCase: RefreshPurchase
	listPurchasesUseCase: ListPurchases
	listAdminPurchasesUseCase: ListAdminPurchases
	refundPurchaseUseCase: RefundPurchase
	processBillingWebhookUseCase: ProcessBillingWebhook
}

export default class BillingController {
	static startCheckout(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return startCheckoutRoute(request, dependencies)
	}

	static refreshPurchase(
		request: NextRequest,
		dependencies: Dependencies,
		purchaseId: string
	): Promise<NextResponse> {
		return refreshPurchaseRoute(request, dependencies, purchaseId)
	}

	static listPurchases(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return listPurchasesRoute(request, dependencies)
	}

	static listAdminPurchases(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return listAdminPurchasesRoute(request, dependencies)
	}

	static refundPurchase(request: NextRequest, dependencies: Dependencies, purchaseId: string): Promise<NextResponse> {
		return refundPurchaseRoute(request, dependencies, purchaseId)
	}

	static webhook(request: NextRequest, dependencies: Dependencies): Promise<NextResponse> {
		return billingWebhookRoute(request, dependencies)
	}
}
