import type { ProductKey } from '@/constants/products'
import type { AppLocale } from '@/constants/texts'
import { fetchApi, parseApiResponse } from '@/lib/api-error'
import type { AdminPurchaseRow } from '@/useCases/listAdminPurchases.usecase'
import type { PurchaseView } from '@/useCases/shared/purchaseView'

export type { AdminPurchaseRow, PurchaseView }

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
