/**
 * Produtos de compra única. Nome e descrição ficam nos textos (`billing.products`), e o que a pessoa recebe em
 * `src/useCases/shared/productDelivery.ts`. A chave vira dado persistido: não
 * renomeie nem apague. Guia: docs/operators/billing.md.
 */
export const PRODUCTS = {
	storage_10gb: { delivery: 'storage', units: 10 * 1024, amountCents: 1990, currency: 'brl' },
	storage_50gb: { delivery: 'storage', units: 50 * 1024, amountCents: 6990, currency: 'brl' },
} as const satisfies Record<string, Product>

export type ProductKey = keyof typeof PRODUCTS

export function isProductKey(value: string): value is ProductKey {
	return Object.hasOwn(PRODUCTS, value)
}

export function productsForSale(): ProductKey[] {
	return Object.entries<Product>(PRODUCTS).flatMap(([key, { retired }]) => (retired || !isProductKey(key) ? [] : key))
}

export type Product = {
	delivery: ProductDelivery
	/** Quanto se entrega, na unidade da entrega. */
	units: number
	/** Na menor unidade da moeda. */
	amountCents: number
	currency: string
	/** Fora de venda. A linha fica: quem já comprou ainda pode ter reembolso. */
	retired?: boolean
}

/** `storage`: espaço extra, em MB. */
export type ProductDelivery = 'storage'

export const PURCHASE_STATUSES = ['pending', 'awaiting_payment', 'paid', 'failed', 'expired'] as const

export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number]

/** Ainda pode virar paga: a tela e a tarefa periódica continuam conferindo. */
export const OPEN_PURCHASE_STATUSES: readonly PurchaseStatus[] = ['pending', 'awaiting_payment']

/** A Stripe aceita de 30 minutos a 24 horas. */
export const CHECKOUT_TTL_MS = 60 * 60 * 1000
