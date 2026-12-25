/**
 * Planos de assinatura. Nome e descrição ficam nos textos (`billing.plans`). A chave vira dado persistido, aqui e na
 * Stripe: não renomeie nem apague. Guia: docs/operators/billing.md.
 */
export const PLANS = {
	plus: { storageMb: 100 * 1024, currency: 'brl', prices: { month: 1490, year: 14900 } },
	pro: { storageMb: 500 * 1024, currency: 'brl', prices: { month: 3990, year: 39900 } },
} as const satisfies Record<string, Plan>

export type PlanKey = keyof typeof PLANS

export type Plan = {
	/** O que o plano dá. Acrescente aqui os benefícios do seu app. */
	storageMb: number
	currency: string
	/** Na menor unidade da moeda. Mudar o preço não afeta quem já assina. */
	prices: Record<PlanInterval, number>
	/** Fora de venda. A linha fica: quem já assina continua com o plano. */
	retired?: boolean
}

export const PLAN_INTERVALS = ['month', 'year'] as const

export type PlanInterval = (typeof PLAN_INTERVALS)[number]

/**
 * Começo dos ids criados na Stripe. Troque antes da primeira venda se outro app usa a mesma conta da Stripe, e nunca
 * depois.
 */
export const STRIPE_PLAN_PREFIX = 'app_plan_'

export function isPlanKey(value: string): value is PlanKey {
	return Object.hasOwn(PLANS, value)
}

export function plansForSale(): PlanKey[] {
	return Object.entries<Plan>(PLANS).flatMap(([key, { retired }]) => (retired || !isPlanKey(key) ? [] : key))
}

/** Dá direito ao plano. Em `past_due` a Stripe ainda está tentando cobrar. */
const ACTIVE = new Set(['active', 'trialing', 'past_due'])

/** Ainda existe na Stripe: outra assinatura cobraria em dobro. */
const OPEN = new Set([...ACTIVE, 'unpaid', 'paused'])

export const OPEN_SUBSCRIPTION_STATUSES: readonly string[] = [...OPEN]

export const isActiveSubscription = (status: string | null): boolean => status !== null && ACTIVE.has(status)

export const isOpenSubscription = (status: string | null): boolean => status !== null && OPEN.has(status)
