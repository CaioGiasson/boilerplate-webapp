import { randomBytes } from 'node:crypto'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { getAppBaseUrl } from '@/config/env'
import { ConflictError, NotFoundError, ValidationError } from '@/errors'
import { CHECKOUT_TTL_MS, isProductKey, PRODUCTS, productsForSale } from '@/constants/products'
import type { AppLocale } from '@/constants/texts'
import PurchaseRepository from '@/repositories/Purchase.repository'
import UserRepository from '@/repositories/User.repository'
import { getBillingService } from '@/services/Billing/Stripe.service'
import { PaymentNotFoundError, type BillingPort } from '@/services/Billing/billing.port'
import { productName } from '@/useCases/shared/notifyPurchaseChange'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'

type Input = { userId: string; productKey: string; locale: AppLocale }

type Output = { purchaseId: string; checkoutUrl: string }

/** Abre a página de pagamento da Stripe, ou devolve a que já está aberta para o mesmo produto. */
export default class StartCheckout extends UseCaseMasterPort<Input, Output> {
	constructor(
		private readonly syncPurchase: SyncPurchase,
		private readonly billing: BillingPort = getBillingService()
	) {
		super()
	}

	/** Uma gravação só, depois da chamada externa. */
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
		if (!isProductKey(input.productKey)) throw new ValidationError('Unknown product')
	}

	async execute({ userId, productKey, locale }: Input, { prisma }: Injectables): Promise<Output> {
		if (!this.billing.isEnabled() || !isProductKey(productKey) || !productsForSale().includes(productKey))
			throw new NotFoundError('Store is not available')
		const user = await new UserRepository(prisma).findById(userId)
		if (!user) throw new NotFoundError('User not found')

		const purchases = new PurchaseRepository(prisma)
		const { units, amountCents, currency } = PRODUCTS[productKey]
		const open = await purchases.findLatestOpen(userId, productKey)
		const current = open && (await this.readOpen(open.id))
		if (current) {
			const { purchase, checkoutUrl } = current
			if (purchase.status === 'awaiting_payment') {
				throw new ConflictError('A payment for this product is being confirmed', 'PURCHASE_PENDING')
			}
			if (checkoutUrl && purchase.amountCents === amountCents && purchase.currency === currency) {
				return { purchaseId: purchase.id, checkoutUrl }
			}
		}

		// O id nasce antes: vai para a Stripe, e a compra só é gravada quando a página existe.
		const purchaseId = randomBytes(12).toString('hex')
		const storeUrl = `${getAppBaseUrl()}/${locale}/store`
		const checkout = await this.billing.createCheckout({
			purchaseId,
			email: user.email,
			productName: productName(productKey, locale),
			amountCents,
			currency,
			locale,
			successUrl: `${storeUrl}?purchase=${purchaseId}`,
			cancelUrl: storeUrl,
			expiresAt: new Date(Date.now() + CHECKOUT_TTL_MS),
		})
		await purchases.create({
			id: purchaseId,
			userId,
			productKey,
			units,
			amountCents,
			currency,
			checkoutSessionId: checkout.id,
		})
		return { purchaseId, checkoutUrl: checkout.url }
	}

	/** `null` quando a Stripe não conhece a compra (a conta ou o modo mudou): ela não pode travar a próxima. */
	private async readOpen(purchaseId: string) {
		try {
			return await this.syncPurchase.run({ purchaseId })
		} catch (error: unknown) {
			if (error instanceof PaymentNotFoundError) return null
			throw error
		}
	}
}
