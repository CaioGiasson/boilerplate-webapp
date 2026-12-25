import * as React from 'react'
import { usePolling } from '@/components/store/usePolling'
import { getSubscriptionRequest, refreshSubscriptionRequest, type SubscriptionView } from '@/lib/billing-client'

/** Como a pessoa voltou da Stripe: da página de assinar ou do portal. */
export type SubscriptionReturn = 'started' | 'changed'

export type SubscriptionNotice = 'checking' | 'active' | 'awaiting' | 'error'

export type SubscriptionStatus = {
	/** `undefined` enquanto carrega. */
	subscription: SubscriptionView | null | undefined
	failed: boolean
	/** O que dizer a quem acabou de assinar. */
	notice: SubscriptionNotice | null
	reload: () => Promise<void>
}

/** A assinatura da pessoa. Na volta da Stripe pergunta a ela, sem esperar o webhook. */
export function useSubscription(returned: SubscriptionReturn | undefined): SubscriptionStatus {
	const [subscription, setSubscription] = React.useState<SubscriptionView | null>()
	const [failed, setFailed] = React.useState(false)
	const [notice, setNotice] = React.useState<SubscriptionNotice | null>('checking')
	const started = returned === 'started'

	const onRead = React.useCallback(
		(current: SubscriptionView | null) => {
			setSubscription(current)
			setFailed(false)
			const next = noticeOf(current)
			setNotice(next)
			return !started || next !== 'awaiting'
		},
		[started]
	)
	const onError = React.useCallback(() => {
		setFailed(true)
		setNotice('error')
	}, [])
	usePolling(returned ? refreshSubscriptionRequest : getSubscriptionRequest, onRead, onError)

	const reload = React.useCallback(async () => {
		try {
			onRead(await refreshSubscriptionRequest())
		} catch {
			onError()
		}
	}, [onRead, onError])

	return { subscription, failed, notice: started ? notice : null, reload }
}

/** `null`: endereço antigo de uma assinatura que já terminou. */
function noticeOf(subscription: SubscriptionView | null): SubscriptionNotice | null {
	if (subscription?.active) return 'active'
	return !subscription?.status || subscription.status === 'incomplete' ? 'awaiting' : null
}
