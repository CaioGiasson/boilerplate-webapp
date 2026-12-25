import { NextRequest, NextResponse } from 'next/server'
import type ProcessBillingWebhook from '@/useCases/processBillingWebhook.usecase'
import ApiPresenter from '@/utils/Api.presenter'
import { handleRoute } from '@/utils/routeHandler'

type Dependencies = { processBillingWebhookUseCase: ProcessBillingWebhook }

/** Chamada pela Stripe, sem sessão nem `Origin`: a credencial é a assinatura do corpo, que precisa chegar intacto. */
export default async function billingWebhookRoute(
	request: NextRequest,
	dependencies: Dependencies
): Promise<NextResponse> {
	return handleRoute(async () => {
		await dependencies.processBillingWebhookUseCase.run({
			rawBody: await request.text(),
			signature: request.headers.get('stripe-signature') ?? '',
		})
		return NextResponse.json(ApiPresenter.success('Event received', null))
	})
}
