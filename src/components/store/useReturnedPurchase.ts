import * as React from 'react'
import { usePolling } from '@/components/store/usePolling'
import { OPEN_PURCHASE_STATUSES } from '@/constants/products'
import { refreshPurchaseRequest, type PurchaseView } from '@/lib/billing-client'

export type ReturnedPurchaseState = 'checking' | 'paid' | 'awaiting' | 'failed' | 'error'

/**
 * Na volta da Stripe, confere a compra até ela sair do estado de espera. `null` quando não há o que avisar: endereço
 * antigo de uma compra já devolvida ou contestada.
 */
export function useReturnedPurchase(
	purchaseId: string | undefined,
	onChecked: (purchase: PurchaseView) => void
): ReturnedPurchaseState | null {
	const [state, setState] = React.useState<ReturnedPurchaseState | null>('checking')

	const read = React.useMemo(() => (purchaseId ? () => refreshPurchaseRequest(purchaseId) : null), [purchaseId])
	const onRead = React.useCallback(
		(purchase: PurchaseView) => {
			onChecked(purchase)
			const next = stateOf(purchase)
			setState(next)
			return next !== 'awaiting'
		},
		[onChecked]
	)
	const onError = React.useCallback(() => setState('error'), [])
	usePolling(read, onRead, onError)

	return purchaseId ? state : null
}

function stateOf({ status, disputed, refundedCents, amountCents }: PurchaseView): ReturnedPurchaseState | null {
	if (status === 'paid') return disputed || refundedCents >= amountCents ? null : 'paid'
	return OPEN_PURCHASE_STATUSES.includes(status) ? 'awaiting' : 'failed'
}
