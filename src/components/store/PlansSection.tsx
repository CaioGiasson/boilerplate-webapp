'use client'

import * as React from 'react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { useSubscription, type SubscriptionReturn } from '@/components/store/useSubscription'
import { isPlanKey, PLAN_INTERVALS, PLANS, plansForSale, type PlanInterval, type PlanKey } from '@/constants/plans'
import type { AppLocale } from '@/constants/texts'
import { Button } from '@/design-system/Button'
import { Skeleton } from '@/design-system/Skeleton'
import { Tabs } from '@/design-system/Tabs'
import { useToast } from '@/design-system/Toast'
import { ApiClientError } from '@/lib/api-error'
import { openPortalRequest, startSubscriptionRequest, type SubscriptionView } from '@/lib/billing-client'
import { formatMoney } from '@/utils/money'

const NOTICE_TEXT = {
	checking: 'returnChecking',
	active: 'subscriptionActive',
	awaiting: 'returnAwaiting',
	error: 'returnError',
} as const

type PlansSectionProps = { impersonating: boolean; returned?: SubscriptionReturn }

export function PlansSection({ impersonating, returned }: PlansSectionProps) {
	const t = useTranslations('billing')
	const locale = useLocale() as AppLocale
	const { toast } = useToast()
	const { subscription, failed, notice, reload } = useSubscription(returned)
	const [opening, setOpening] = React.useState(false)

	React.useEffect(() => {
		// O botão Voltar do navegador devolve a página como estava, com o botão ainda travado.
		const unlock = () => setOpening(false)
		window.addEventListener('pageshow', unlock)
		return () => window.removeEventListener('pageshow', unlock)
	}, [])

	const goTo = async (open: () => Promise<string>) => {
		setOpening(true)
		try {
			window.location.assign(await open())
		} catch (error: unknown) {
			const subscribed = error instanceof ApiClientError && error.code === 'ALREADY_SUBSCRIBED'
			toast({ variant: 'error', title: t(subscribed ? 'alreadySubscribed' : 'checkoutError') })
			if (subscribed) await reload()
			setOpening(false)
		}
	}

	return (
		<section className="flex flex-col gap-3" aria-busy={subscription === undefined && !failed} data-testid="plans">
			<h2 className="text-lg font-semibold">{t('plansTitle')}</h2>
			{notice ? (
				<p role="status" className="rounded-md border border-border bg-surface p-3 text-sm">
					{t(NOTICE_TEXT[notice])}
				</p>
			) : null}
			{subscription === undefined ? (
				failed ? (
					<p className="text-sm text-destructive">{t('subscriptionLoadError')}</p>
				) : (
					<Skeleton className="h-32 w-full" />
				)
			) : subscription?.open ? (
				<CurrentPlan
					subscription={subscription}
					disabled={impersonating || opening}
					onManage={() => void goTo(async () => (await openPortalRequest({ locale })).portalUrl)}
				/>
			) : (
				<PlanList
					// Assinar de novo enquanto a Stripe confirma cobraria em dobro.
					disabled={impersonating || opening || notice === 'checking' || notice === 'awaiting'}
					onSubscribe={(planKey, interval) =>
						void goTo(
							async () => (await startSubscriptionRequest({ planKey, interval, locale })).checkoutUrl
						)
					}
				/>
			)}
		</section>
	)
}

type CurrentPlanProps = { subscription: SubscriptionView; disabled: boolean; onManage: () => void }

function CurrentPlan({ subscription, disabled, onManage }: CurrentPlanProps) {
	const t = useTranslations('billing')
	const format = useFormatter()
	const { planKey, status, active, currentPeriodEnd, endsAt } = subscription
	const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'long' })

	const situation = () => {
		if (!active) return t('planSuspended')
		if (status === 'past_due') return t('planPastDue')
		if (endsAt) return t('planEnds', { date: date(endsAt) })
		return currentPeriodEnd ? t('planRenews', { date: date(currentPeriodEnd) }) : null
	}

	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
			<div className="flex flex-col gap-1">
				<h3 className="font-semibold">
					{planKey && isPlanKey(planKey) ? t(`plans.${planKey}.name`) : t('unknownPlan')}
				</h3>
				<p className="text-sm text-muted-foreground">{situation()}</p>
			</div>
			<Button type="button" variant="outline" disabled={disabled} onClick={onManage}>
				{t('managePlan')}
			</Button>
		</div>
	)
}

type PlanListProps = { disabled: boolean; onSubscribe: (planKey: PlanKey, interval: PlanInterval) => void }

function PlanList({ disabled, onSubscribe }: PlanListProps) {
	const t = useTranslations('billing')
	const locale = useLocale() as AppLocale
	const [interval, setInterval] = React.useState<PlanInterval>('month')

	return (
		<>
			<p className="text-sm text-muted-foreground">{t('plansHint')}</p>
			<Tabs
				label={t('intervalLabel')}
				items={PLAN_INTERVALS.map((id) => ({ id, label: t(`intervals.${id}`) }))}
				value={interval}
				onValueChange={(id) => setInterval(id as PlanInterval)}
			>
				<ul className="grid gap-4 sm:grid-cols-2">
					{plansForSale().map((key) => {
						const { prices, currency } = PLANS[key]
						return (
							<li
								key={key}
								className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
							>
								<h3 className="font-semibold">{t(`plans.${key}.name`)}</h3>
								<p className="flex-1 text-sm text-muted-foreground">{t(`plans.${key}.description`)}</p>
								<div className="flex items-center justify-between gap-3">
									<span className="text-lg font-semibold tabular-nums">
										{t(`pricePer.${interval}`, {
											price: formatMoney(prices[interval], currency, locale),
										})}
									</span>
									<Button
										type="button"
										aria-label={t('subscribePlan', { plan: t(`plans.${key}.name`) })}
										disabled={disabled}
										onClick={() => onSubscribe(key, interval)}
									>
										{t('subscribe')}
									</Button>
								</div>
							</li>
						)
					})}
				</ul>
			</Tabs>
		</>
	)
}
