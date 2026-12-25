import type { PlanInterval, PlanKey } from '@/constants/plans'
import type { ProductKey } from '@/constants/products'
import type { AppLocale } from '@/constants/texts'
import { fetchApi, parseApiResponse } from '@/lib/api-error'
import type { AdminPurchaseRow } from '@/useCases/listAdminPurchases.usecase'
import type { PurchaseView } from '@/useCases/shared/purchaseView'
import type { SubscriptionView } from '@/useCases/shared/subscriptionView'

export type { AdminPurchaseRow, PurchaseView, SubscriptionView }

type PurchasesPage<T> = { items: T[]; pageInfo: { nextCursor: string | null; hasNext: boolean; limit: number } }

async function postJson<T>(url: string, body: unknown = {}): Promise<T> {
	const response = await fetchApi(url, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	})
	return parseApiResponse<T>(response)
}

async function getPage<T>(url: string, cursor?: string): Promise<PurchasesPage<T>> {
	const query = cursor ? `?${new URLSearchParams({ cursor })}` : ''
	return parseApiResponse(await fetchApi(`${url}${query}`, { credentials: 'include' }))
}

export function startCheckoutRequest(input: {
	productKey: ProductKey
	locale: AppLocale
}): Promise<{ purchaseId: string; checkoutUrl: string }> {
	return postJson('/api/v1/purchases/checkout', input)
}

export function refreshPurchaseRequest(id: string): Promise<PurchaseView> {
	return postJson(`/api/v1/purchases/${encodeURIComponent(id)}/refresh`)
}

export function listPurchasesRequest(cursor?: string): Promise<PurchasesPage<PurchaseView>> {
	return getPage('/api/v1/purchases', cursor)
}

export function listAdminPurchasesRequest(cursor?: string): Promise<PurchasesPage<AdminPurchaseRow>> {
	return getPage('/api/v1/admin/purchases', cursor)
}

export function refundPurchaseRequest(
	id: string,
	input: { amountCents: number; seenRefundedCents: number; requestId: string }
): Promise<PurchaseView> {
	return postJson(`/api/v1/admin/purchases/${encodeURIComponent(id)}/refund`, input)
}

type SubscriptionPayload = { subscription: SubscriptionView | null }

export async function getSubscriptionRequest(): Promise<SubscriptionView | null> {
	const response = await fetchApi('/api/v1/subscription', { credentials: 'include' })
	return (await parseApiResponse<SubscriptionPayload>(response)).subscription
}

export async function refreshSubscriptionRequest(): Promise<SubscriptionView | null> {
	return (await postJson<SubscriptionPayload>('/api/v1/subscription/refresh')).subscription
}

export function startSubscriptionRequest(input: {
	planKey: PlanKey
	interval: PlanInterval
	locale: AppLocale
}): Promise<{ checkoutUrl: string }> {
	return postJson('/api/v1/subscription/checkout', input)
}

export function openPortalRequest(input: { locale: AppLocale }): Promise<{ portalUrl: string }> {
	return postJson('/api/v1/subscription/portal', input)
}
