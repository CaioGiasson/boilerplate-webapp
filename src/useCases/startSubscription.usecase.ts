import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { getAppBaseUrl } from '@/config/env'
import { ConflictError, NotFoundError, ValidationError } from '@/errors'
import { isOpenSubscription, isPlanKey, plansForSale, type PlanInterval } from '@/constants/plans'
import { CHECKOUT_TTL_MS } from '@/constants/products'
import type { AppLocale } from '@/constants/texts'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import UserRepository from '@/repositories/User.repository'
import { PaymentNotFoundError } from '@/services/Billing/billing.port'
import { getSubscriptionsService } from '@/services/Billing/StripeSubscriptions.service'
import type { SubscriptionsPort } from '@/services/Billing/subscriptions.port'
import type SyncSubscription from '@/useCases/syncSubscription.usecase'

type Input = { userId: string; planKey: string; interval: PlanInterval; locale: AppLocale }

type Output = { checkoutUrl: string }

/** Abre a página da Stripe para assinar um plano. Quem já assina troca de plano pelo portal. */
export default class StartSubscription extends UseCaseMasterPort<Input, Output> {
	constructor(
		private readonly syncSubscription: SyncSubscription,
		private readonly subscriptions: SubscriptionsPort = getSubscriptionsService()
	) {
		super()
	}

	/** Uma gravação só, entre chamadas externas. */
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
		if (!isPlanKey(input.planKey)) throw new ValidationError('Unknown plan')
	}

	async execute({ userId, planKey, interval, locale }: Input, { prisma }: Injectables): Promise<Output> {
		if (!this.subscriptions.isEnabled() || !isPlanKey(planKey) || !plansForSale().includes(planKey))
			throw new NotFoundError('Plan is not available')
		const user = await new UserRepository(prisma).findById(userId)
		if (!user) throw new NotFoundError('User not found')

		const repository = new SubscriptionRepository(prisma)
		const storeUrl = `${getAppBaseUrl()}/${locale}/store`
		const openCheckout = async (customerId: string, newCustomer: boolean) => {
			await repository.saveCheckout({ userId, customerId, newCustomer })
			const checkoutUrl = await this.subscriptions.openCheckout({
				customerId,
				userId,
				planKey,
				interval,
				locale,
				successUrl: `${storeUrl}?subscription=started`,
				cancelUrl: storeUrl,
				expiresAt: new Date(Date.now() + CHECKOUT_TTL_MS),
			})
			return { checkoutUrl }
		}

		const previousId = (await repository.findByUser(userId))?.customerId ?? null
		if (previousId) {
			try {
				const { status } = await this.syncSubscription.run({ userId })
				if (isOpenSubscription(status)) {
					throw new ConflictError('There is already a subscription', 'ALREADY_SUBSCRIBED')
				}
				return await openCheckout(previousId, false)
			} catch (error: unknown) {
				// O cliente foi apagado na Stripe, ou a conta mudou: começa de novo com outro.
				if (!(error instanceof PaymentNotFoundError)) throw error
			}
		}
		const customerId = await this.subscriptions.createCustomer({ userId, email: user.email, previousId })
		return openCheckout(customerId, true)
	}
}
