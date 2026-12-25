import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { getAppBaseUrl } from '@/config/env'
import { NotFoundError, ValidationError } from '@/errors'
import type { AppLocale } from '@/constants/texts'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import { getSubscriptionsService } from '@/services/Billing/StripeSubscriptions.service'
import type { SubscriptionsPort } from '@/services/Billing/subscriptions.port'

type Input = { userId: string; locale: AppLocale }

type Output = { portalUrl: string }

/** Abre a página da Stripe em que a pessoa troca de plano, cancela, troca o cartão e vê as faturas. */
export default class OpenBillingPortal extends UseCaseMasterPort<Input, Output> {
	constructor(private readonly subscriptions: SubscriptionsPort = getSubscriptionsService()) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
	}

	async execute({ userId, locale }: Input, { prisma }: Injectables): Promise<Output> {
		const subscription = await new SubscriptionRepository(prisma).findByUser(userId)
		if (!subscription || !this.subscriptions.isEnabled()) throw new NotFoundError('Subscription not found')
		const portalUrl = await this.subscriptions.openPortal({
			customerId: subscription.customerId,
			locale,
			returnUrl: `${getAppBaseUrl()}/${locale}/store?subscription=changed`,
		})
		return { portalUrl }
	}
}
