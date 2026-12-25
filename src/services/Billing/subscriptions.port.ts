import type { PlanInterval, PlanKey } from '@/constants/plans'
import type { SubscriptionState } from '@/repositories/Subscription.repository'

/** Provedor de assinaturas. Adaptador atual: Stripe. Lança `PaymentNotFoundError` quando ele não conhece o cliente. */
export type SubscriptionsPort = {
	isEnabled(): boolean
	createCustomer(input: { userId: string; email: string; previousId: string | null }): Promise<string>
	/** A assinatura que vale: a que está em dia, senão a que ainda está aberta, senão a mais recente. */
	read(customerId: string): Promise<SubscriptionState>
	/** Para de cobrar em todas. O que já foi pago vale até o fim; a que está com pagamento atrasado termina na hora. */
	stopRenewals(customerId: string): Promise<void>
	/** Fecha as páginas de assinatura abertas antes e abre outra. */
	openCheckout(input: {
		customerId: string
		userId: string
		planKey: PlanKey
		interval: PlanInterval
		locale: string
		successUrl: string
		cancelUrl: string
		expiresAt: Date
	}): Promise<string>
	/** Página da Stripe para trocar de plano, cancelar, trocar o cartão e ver as faturas. */
	openPortal(input: { customerId: string; locale: string; returnUrl: string }): Promise<string>
}
