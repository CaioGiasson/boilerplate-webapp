import { createHash } from 'node:crypto'
import type Stripe from 'stripe'
import type { StripeConfig } from '@/config/env'
import {
	isActiveSubscription,
	isOpenSubscription,
	isPlanKey,
	PLAN_INTERVALS,
	PLANS,
	plansForSale,
	STRIPE_PLAN_PREFIX,
	type PlanInterval,
	type PlanKey,
} from '@/constants/plans'
import { DEFAULT_LOCALE, messagesByLocale } from '@/constants/texts'
import { IntegrationError } from '@/errors'
import { NO_SUBSCRIPTION, type SubscriptionState } from '@/repositories/Subscription.repository'
import { idOf, refusalOf, StripeClient, throwNotFoundOr } from '@/services/Billing/stripeClient'
import type { SubscriptionsPort } from '@/services/Billing/subscriptions.port'

const dateOf = (seconds: number | null | undefined): Date | null => (seconds ? new Date(seconds * 1000) : null)

const stripeLocale = (locale: string) => (locale === 'pt' ? 'pt-BR' : (locale as 'en' | 'es'))

/**
 * Assinaturas pela Stripe: Checkout para assinar e portal do cliente para o resto. Produtos, preços e portal são criados
 * na Stripe a partir de `PLANS`, na primeira vez em que são usados.
 */
export default class StripeSubscriptionsService implements SubscriptionsPort {
	private readonly client: StripeClient
	/** Preço e portal não mudam enquanto o processo vive: `PLANS` é código. */
	private readonly cache = new Map<string, Promise<string>>()

	constructor(config?: StripeConfig | null) {
		this.client = new StripeClient(config)
	}

	isEnabled(): boolean {
		return this.client.isEnabled()
	}

	async createCustomer(input: { userId: string; email: string; previousId: string | null }): Promise<string> {
		// Dois pedidos ao mesmo tempo recebem o mesmo cliente; e-mail ou cliente anterior diferente pede outro.
		const key = createHash('sha256').update(JSON.stringify(input)).digest('hex')
		const { id } = await this.client.call((stripe) =>
			stripe.customers.create(
				{ email: input.email, metadata: { userId: input.userId } },
				{ idempotencyKey: `customer:${key}` }
			)
		)
		return id
	}

	async read(customerId: string): Promise<SubscriptionState> {
		const newestFirst = (await this.list(customerId)).sort((a, b) => b.created - a.created)
		const current =
			newestFirst.find(({ status }) => isActiveSubscription(status)) ??
			newestFirst.find(({ status }) => isOpenSubscription(status)) ??
			newestFirst[0]
		return current ? stateOf(current) : NO_SUBSCRIPTION
	}

	async stopRenewals(customerId: string): Promise<void> {
		for (const subscription of await this.list(customerId)) {
			const { id, status } = subscription
			if (!isOpenSubscription(status)) continue
			// O período atual não foi pago, e a Stripe continuaria tentando cobrar: termina já.
			const unpaid = status === 'past_due' || status === 'unpaid'
			if (!unpaid && stateOf(subscription).endsAt) continue
			// Uma troca marcada para o fim do período impede o cancelamento.
			const scheduleId = idOf(subscription.schedule)
			if (scheduleId) await this.client.call((stripe) => stripe.subscriptionSchedules.release(scheduleId))
			await this.client.call((stripe) =>
				unpaid
					? stripe.subscriptions.cancel(id)
					: stripe.subscriptions.update(id, { cancel_at_period_end: true })
			)
		}
	}

	async openCheckout(input: Parameters<SubscriptionsPort['openCheckout']>[0]): Promise<string> {
		const price = await this.ensurePrice(input.planKey, input.interval)
		const { customerId } = input
		// Duas páginas abertas e pagas dariam duas assinaturas.
		const open = await this.client
			.call((stripe) => stripe.checkout.sessions.list({ customer: customerId, status: 'open', limit: 100 }))
			.catch(throwNotFoundOr)
		for (const { id } of open.data) await this.client.call((stripe) => stripe.checkout.sessions.expire(id))

		const { url } = await this.client
			.call((stripe) =>
				stripe.checkout.sessions.create({
					mode: 'subscription',
					customer: customerId,
					client_reference_id: input.userId,
					line_items: [{ price, quantity: 1 }],
					locale: stripeLocale(input.locale),
					success_url: input.successUrl,
					cancel_url: input.cancelUrl,
					expires_at: Math.floor(input.expiresAt.getTime() / 1000),
				})
			)
			.catch(throwNotFoundOr)
		if (!url) throw new IntegrationError('Stripe returned a checkout without a page')
		return url
	}

	async openPortal(input: { customerId: string; locale: string; returnUrl: string }): Promise<string> {
		const configuration = await this.ensurePortal()
		const { url } = await this.client
			.call((stripe) =>
				stripe.billingPortal.sessions.create({
					customer: input.customerId,
					configuration,
					locale: stripeLocale(input.locale),
					return_url: input.returnUrl,
				})
			)
			.catch(throwNotFoundOr)
		return url
	}

	private async list(customerId: string): Promise<Stripe.Subscription[]> {
		try {
			const { data } = await this.client.call((stripe) =>
				stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 100 })
			)
			return data
		} catch (error: unknown) {
			if (refusalOf(error)?.code !== 'resource_missing') throw error
			// Cliente apagado no painel não tem mais assinatura. O de outra conta da Stripe segue como erro: uma chave
			// trocada por engano não pode encerrar os planos de todo mundo.
			const customer = await this.client
				.call((stripe) => stripe.customers.retrieve(customerId))
				.catch(throwNotFoundOr)
			if (customer.deleted) return []
			throw error
		}
	}

	private once(key: string, create: () => Promise<string>): Promise<string> {
		const cached = this.cache.get(key)
		if (cached) return cached
		const created = create().catch((error: unknown) => {
			this.cache.delete(key)
			throw error
		})
		this.cache.set(key, created)
		return created
	}

	/** O valor faz parte da chave: preço novo no código cria outro na Stripe, e quem já assina fica com o antigo. */
	private ensurePrice(planKey: PlanKey, interval: PlanInterval): Promise<string> {
		const { currency, prices } = PLANS[planKey]
		const lookupKey = `${STRIPE_PLAN_PREFIX}${planKey}_${interval}_${prices[interval]}_${currency}`
		return this.once(lookupKey, async () => {
			const { data } = await this.client.call((stripe) =>
				stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 })
			)
			if (data[0]) return data[0].id
			const product = await this.ensureProduct(planKey)
			const { id } = await this.client.call((stripe) =>
				stripe.prices.create(
					{
						product,
						currency,
						unit_amount: prices[interval],
						recurring: { interval },
						lookup_key: lookupKey,
						transfer_lookup_key: true,
					},
					{ idempotencyKey: `price:${lookupKey}` }
				)
			)
			return id
		})
	}

	private ensureProduct(planKey: PlanKey): Promise<string> {
		const id = `${STRIPE_PLAN_PREFIX}${planKey}`
		return this.once(id, async () => {
			const { name } = messagesByLocale[DEFAULT_LOCALE].billing.plans[planKey]
			try {
				await this.client.call((stripe) => stripe.products.create({ id, name }))
			} catch (error: unknown) {
				if (refusalOf(error)?.code !== 'resource_already_exists') throw error
			}
			return id
		})
	}

	/** Trocar de plano cobra a diferença na hora; ir para um mais barato ou mais curto espera o fim do período. */
	private ensurePortal(): Promise<string> {
		return this.once('portal', async () => {
			const products = await Promise.all(
				plansForSale().map(async (planKey) => ({
					prices: await Promise.all(PLAN_INTERVALS.map((interval) => this.ensurePrice(planKey, interval))),
					product: await this.ensureProduct(planKey),
				}))
			)
			const settings = {
				features: {
					customer_update: { enabled: true, allowed_updates: ['email', 'address', 'tax_id'] },
					invoice_history: { enabled: true },
					payment_method_update: { enabled: true },
					subscription_cancel: { enabled: true, mode: 'at_period_end' },
					subscription_update: {
						// Sem plano à venda não há para onde trocar, mas cancelar continua valendo.
						enabled: products.length > 0,
						default_allowed_updates: ['price'],
						proration_behavior: 'always_invoice',
						schedule_at_period_end: {
							conditions: [{ type: 'decreasing_item_amount' }, { type: 'shortening_interval' }],
						},
						products,
					},
				},
			} satisfies Stripe.BillingPortal.ConfigurationCreateParams
			const signature = createHash('sha256').update(JSON.stringify(settings)).digest('hex')
			const metadata = { app: STRIPE_PLAN_PREFIX, signature }

			const { data } = await this.client.call((stripe) =>
				stripe.billingPortal.configurations.list({ active: true, limit: 100 })
			)
			const existing = data.find((item) => item.metadata?.app === STRIPE_PLAN_PREFIX)
			if (existing?.metadata?.signature === signature) return existing.id
			const { id } = await this.client.call((stripe) =>
				existing
					? stripe.billingPortal.configurations.update(existing.id, { ...settings, metadata })
					: stripe.billingPortal.configurations.create({ ...settings, metadata })
			)
			return id
		})
	}
}

function stateOf(subscription: Stripe.Subscription): SubscriptionState {
	const item = subscription.items.data[0]
	const productId = idOf(item?.price.product) ?? ''
	const planKey = productId.startsWith(STRIPE_PLAN_PREFIX) ? productId.slice(STRIPE_PLAN_PREFIX.length) : ''
	const currentPeriodEnd = dateOf(item?.current_period_end)
	return {
		planKey: isPlanKey(planKey) ? planKey : null,
		interval: item?.price.recurring?.interval ?? null,
		status: subscription.status,
		currentPeriodEnd,
		endsAt: dateOf(subscription.cancel_at) ?? (subscription.cancel_at_period_end ? currentPeriodEnd : null),
	}
}

let sharedService: SubscriptionsPort | undefined

export function getSubscriptionsService(): SubscriptionsPort {
	sharedService ??= new StripeSubscriptionsService()
	return sharedService
}
