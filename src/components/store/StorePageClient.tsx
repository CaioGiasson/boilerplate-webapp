'use client'

import * as React from 'react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/AuthProvider'
import { PlansSection } from '@/components/store/PlansSection'
import { PurchaseStatusBadge } from '@/components/store/PurchaseStatusBadge'
import { useProductName } from '@/components/store/useProductName'
import { useReturnedPurchase } from '@/components/store/useReturnedPurchase'
import type { SubscriptionReturn } from '@/components/store/useSubscription'
import { PRODUCTS, productsForSale, type ProductKey } from '@/constants/products'
import type { AppLocale } from '@/constants/texts'
import { Button } from '@/design-system/Button'
import { Title } from '@/design-system/Title'
import { useToast } from '@/design-system/Toast'
import { useRouter } from '@/i18n/navigation'
import { ApiClientError } from '@/lib/api-error'
import { listPurchasesRequest, startCheckoutRequest, type PurchaseView } from '@/lib/billing-client'
import { formatMoney } from '@/utils/money'

const RETURN_TEXT = {
	checking: 'returnChecking',
	paid: 'returnPaid',
	awaiting: 'returnAwaiting',
	failed: 'returnFailed',
	error: 'returnError',
} as const

type StoreReturn = { returnedPurchaseId?: string; subscriptionReturn?: SubscriptionReturn }

export function StorePageClient(props: StoreReturn) {
	const { user, loading } = useAuth()
	const router = useRouter()

	React.useEffect(() => {
		if (!loading && !user) router.replace('/login')
	}, [loading, user, router])

	if (loading || !user) return null
	return <Store key={user.id} impersonating={Boolean(user.impersonation)} {...props} />
}

function Store({ impersonating, returnedPurchaseId, subscriptionReturn }: StoreReturn & { impersonating: boolean }) {
	const t = useTranslations('billing')
	const format = useFormatter()
	const locale = useLocale() as AppLocale
	const productName = useProductName()
	const { toast } = useToast()
	const [purchases, setPurchases] = React.useState<PurchaseView[] | null>(null)
	const [nextCursor, setNextCursor] = React.useState<string | null>(null)
	const [failed, setFailed] = React.useState(false)
	const [opening, setOpening] = React.useState<ProductKey | null>(null)

	const load = React.useCallback(
		(cursor?: string) =>
			listPurchasesRequest(cursor).then(
				({ items, pageInfo }) => {
					setPurchases((current) => (cursor && current ? [...current, ...items] : items))
					setNextCursor(pageInfo.nextCursor)
					setFailed(false)
				},
				() => setFailed(true)
			),
		[]
	)

	React.useEffect(() => {
		void load()
	}, [load])

	React.useEffect(() => {
		// O botão Voltar do navegador devolve a página como estava, com o botão ainda travado.
		const unlock = () => setOpening(null)
		window.addEventListener('pageshow', unlock)
		return () => window.removeEventListener('pageshow', unlock)
	}, [])

	const updateRow = React.useCallback((purchase: PurchaseView) => {
		setPurchases((current) => current?.map((item) => (item.id === purchase.id ? purchase : item)) ?? null)
	}, [])
	const returned = useReturnedPurchase(returnedPurchaseId, updateRow)

	const buy = async (productKey: ProductKey) => {
		setOpening(productKey)
		try {
			const { checkoutUrl } = await startCheckoutRequest({ productKey, locale })
			window.location.assign(checkoutUrl)
		} catch (error: unknown) {
			const pending = error instanceof ApiClientError && error.code === 'PURCHASE_PENDING'
			toast({ variant: 'error', title: t(pending ? 'purchasePending' : 'checkoutError') })
			setOpening(null)
		}
	}

	return (
		<div className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-4 sm:p-6" data-testid="store-page">
			<div className="flex flex-col gap-2">
				<Title as="h1">{t('title')}</Title>
				<p className="text-sm text-muted-foreground">{t(impersonating ? 'impersonation' : 'hint')}</p>
			</div>

			{returned ? (
				<p role="status" className="rounded-md border border-border bg-surface p-3 text-sm">
					{t(RETURN_TEXT[returned])}
				</p>
			) : null}

			<PlansSection impersonating={impersonating} returned={subscriptionReturn} />

			<h2 className="text-lg font-semibold">{t('productsTitle')}</h2>
			<ul className="grid gap-4 sm:grid-cols-2">
				{productsForSale().map((key) => (
					<li key={key} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4">
						<h3 className="font-semibold">{t(`products.${key}.name`)}</h3>
						<p className="flex-1 text-sm text-muted-foreground">{t(`products.${key}.description`)}</p>
						<div className="flex items-center justify-between gap-3">
							<span className="text-lg font-semibold tabular-nums">
								{formatMoney(PRODUCTS[key].amountCents, PRODUCTS[key].currency, locale)}
							</span>
							<Button
								type="button"
								aria-label={t('buyProduct', { product: productName(key) })}
								disabled={impersonating || opening !== null}
								onClick={() => void buy(key)}
							>
								{t('buy')}
							</Button>
						</div>
					</li>
				))}
			</ul>

			<section className="flex flex-col gap-3" aria-busy={purchases === null && !failed}>
				<h2 className="text-lg font-semibold">{t('myPurchases')}</h2>
				{failed ? <p className="text-sm text-destructive">{t('loadError')}</p> : null}
				{purchases?.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : null}
				<ul className="flex flex-col gap-2">
					{purchases?.map((purchase) => (
						<li
							key={purchase.id}
							className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-3 text-sm"
							data-testid={`purchase-${purchase.id}`}
						>
							<div>
								<p className="font-medium">{productName(purchase.productKey)}</p>
								<p className="text-xs text-muted-foreground">
									{format.dateTime(new Date(purchase.createdAt), {
										dateStyle: 'medium',
										timeStyle: 'short',
									})}
								</p>
							</div>
							<div className="flex flex-wrap items-center gap-2">
								{purchase.refundedCents > 0 && purchase.refundedCents < purchase.amountCents ? (
									<span className="text-xs text-muted-foreground">
										{t('partlyRefunded', {
											amount: formatMoney(purchase.refundedCents, purchase.currency, locale),
										})}
									</span>
								) : null}
								<span className="tabular-nums">
									{formatMoney(purchase.amountCents, purchase.currency, locale)}
								</span>
								<PurchaseStatusBadge purchase={purchase} />
							</div>
						</li>
					))}
				</ul>
				{nextCursor ? (
					<Button type="button" variant="outline" onClick={() => void load(nextCursor)}>
						{t('loadMore')}
					</Button>
				) : null}
			</section>
		</div>
	)
}
