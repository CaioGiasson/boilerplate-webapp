import * as React from 'react'
import { OPEN_PURCHASE_STATUSES } from '@/constants/products'
import { refreshPurchaseRequest, type PurchaseView } from '@/lib/billing-client'

const POLL_MS = 3_000
const MAX_CHECKS = 10

export type ReturnedPurchaseState = 'checking' | 'paid' | 'awaiting' | 'failed' | 'error'

/**
 * Na volta da Stripe, confere a compra até ela sair do estado de espera, por meio minuto. `null` quando não há o que
 * avisar: endereço antigo de uma compra já devolvida ou contestada.
 */
export function useReturnedPurchase(
	purchaseId: string | undefined,
	onChecked: (purchase: PurchaseView) => void
): ReturnedPurchaseState | null {
	const [state, setState] = React.useState<ReturnedPurchaseState | null>('checking')

	React.useEffect(() => {
		if (!purchaseId) return
		let timer: ReturnType<typeof setTimeout> | undefined
		let cancelled = false

		const check = async (count: number) => {
			try {
				const purchase = await refreshPurchaseRequest(purchaseId)
				if (cancelled) return
				onChecked(purchase)
				if (purchase.status === 'paid') {
					const undone = purchase.disputed || purchase.refundedCents >= purchase.amountCents
					return setState(undone ? null : 'paid')
				}
				if (!OPEN_PURCHASE_STATUSES.includes(purchase.status)) return setState('failed')
				setState('awaiting')
			} catch {
				if (cancelled) return
				setState('error')
			}
			if (count < MAX_CHECKS) timer = setTimeout(() => void check(count + 1), POLL_MS)
		}
		void check(1)
		return () => {
			cancelled = true
			clearTimeout(timer)
		}
	}, [purchaseId, onChecked])

	return purchaseId ? state : null
}
