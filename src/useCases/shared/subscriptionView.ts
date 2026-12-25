import { isActiveSubscription, isOpenSubscription } from '@/constants/plans'
import type { SubscriptionRecord } from '@/repositories/Subscription.repository'

export type SubscriptionView = {
	/** `null` quando o plano não é mais conhecido pelo app. */
	planKey: string | null
	interval: string | null
	status: string | null
	/** Os benefícios do plano valem agora. */
	active: boolean
	/** Existe na Stripe, mesmo sem dar direito: resolva pelo portal, em vez de assinar de novo. */
	open: boolean
	currentPeriodEnd: string | null
	/** Quando termina, se a renovação foi cancelada. */
	endsAt: string | null
}

export function toSubscriptionView(subscription: SubscriptionRecord): SubscriptionView {
	const { planKey, interval, status, currentPeriodEnd, endsAt } = subscription
	return {
		planKey,
		interval,
		status,
		active: isActiveSubscription(status),
		open: isOpenSubscription(status),
		currentPeriodEnd: currentPeriodEnd?.toISOString() ?? null,
		endsAt: endsAt?.toISOString() ?? null,
	}
}
