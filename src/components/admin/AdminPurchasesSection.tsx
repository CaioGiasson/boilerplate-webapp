'use client'

import * as React from 'react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { RefundPurchaseDialog } from '@/components/admin/RefundPurchaseDialog'
import { PurchaseStatusBadge } from '@/components/store/PurchaseStatusBadge'
import { useProductName } from '@/components/store/useProductName'
import { Button } from '@/design-system/Button'
import { DataTable, type DataTableColumn } from '@/design-system/DataTable'
import { EmptyState } from '@/design-system/EmptyState'
import { Pagination } from '@/design-system/Pagination'
import { listAdminPurchasesRequest, type AdminPurchaseRow } from '@/lib/billing-client'
import { formatMoney } from '@/utils/money'

export function AdminPurchasesSection() {
	const t = useTranslations('billing')
	const tAdmin = useTranslations('admin')
	const format = useFormatter()
	const locale = useLocale()
	const productName = useProductName()
	// Um cursor por página já visitada (a primeira é `undefined`): "Anterior" só desempilha.
	const [cursors, setCursors] = React.useState<Array<string | undefined>>([undefined])
	const [data, setData] = React.useState<Awaited<ReturnType<typeof listAdminPurchasesRequest>> | null>(null)
	const [loading, setLoading] = React.useState(true)
	const [failed, setFailed] = React.useState(false)
	const [refunding, setRefunding] = React.useState<AdminPurchaseRow | null>(null)
	const [reloadKey, setReloadKey] = React.useState(0)

	const cursor = cursors[cursors.length - 1]

	React.useEffect(() => {
		let cancelled = false
		setLoading(true)
		setFailed(false)
		listAdminPurchasesRequest(cursor)
			.then((result) => {
				if (!cancelled) setData(result)
			})
			.catch(() => {
				if (!cancelled) setFailed(true)
			})
			.finally(() => {
				if (!cancelled) setLoading(false)
			})
		return () => {
			cancelled = true
		}
	}, [cursor, reloadKey])

	const money = (cents: number, currency: string) => formatMoney(cents, currency, locale)
	const disputeText = (status: string) => (t.has(`dispute.${status}`) ? t(`dispute.${status}`) : status)

	const columns: DataTableColumn<AdminPurchaseRow>[] = [
		{ id: 'buyer', header: t('columnBuyer'), cell: (item) => item.buyerNickname ?? t('deletedAccount') },
		{ id: 'product', header: t('columnProduct'), cell: (item) => productName(item.productKey) },
		{
			id: 'amount',
			header: t('columnAmount'),
			className: 'whitespace-nowrap tabular-nums',
			cell: (item) => money(item.amountCents, item.currency),
		},
		{
			id: 'status',
			header: t('columnStatus'),
			cell: (item) => (
				<span className="flex flex-col items-start gap-1">
					<PurchaseStatusBadge purchase={item} />
					{item.refundedCents > 0 && item.refundedCents < item.amountCents ? (
						<span className="text-xs text-muted-foreground">
							{t('partlyRefunded', { amount: money(item.refundedCents, item.currency) })}
						</span>
					) : null}
					{item.disputeStatus ? (
						<span className="text-xs text-muted-foreground">{disputeText(item.disputeStatus)}</span>
					) : null}
				</span>
			),
		},
		{
			id: 'createdAt',
			header: t('columnCreated'),
			className: 'whitespace-nowrap',
			cell: (item) => format.dateTime(new Date(item.createdAt), { dateStyle: 'medium' }),
		},
		{
			id: 'actions',
			header: <span className="sr-only">{t('columnActions')}</span>,
			align: 'right',
			cell: (item) =>
				item.status === 'paid' && !item.disputed && item.refundedCents < item.amountCents ? (
					<Button
						type="button"
						variant="outline"
						aria-label={t('refundFor', { nickname: item.buyerNickname ?? t('deletedAccount') })}
						onClick={() => setRefunding(item)}
					>
						{t('refund')}
					</Button>
				) : null,
		},
	]

	if (failed) return <p className="text-sm text-destructive">{t('loadError')}</p>

	return (
		<section className="flex flex-col gap-4" aria-busy={loading} data-testid="admin-purchases">
			<h2 className="text-lg font-semibold">{t('adminTitle')}</h2>
			<p className="text-sm text-muted-foreground">{t('adminHint')}</p>

			<DataTable
				caption={t('adminTitle')}
				columns={columns}
				rows={data?.items ?? []}
				getRowId={(item) => item.id}
				loading={loading && !data}
				emptyState={<EmptyState title={t('adminEmpty')} />}
				data-testid="admin-purchases-table"
			/>

			<Pagination
				navLabel={t('paginationLabel')}
				previousLabel={tAdmin('previous')}
				nextLabel={tAdmin('next')}
				hasPrevious={cursors.length > 1}
				hasNext={Boolean(data?.pageInfo.hasNext)}
				disabled={loading}
				summary={tAdmin('pageNumber', { page: cursors.length })}
				onPrevious={() => setCursors((stack) => stack.slice(0, -1))}
				onNext={() => {
					const next = data?.pageInfo.nextCursor
					if (next) setCursors((stack) => [...stack, next])
				}}
			/>

			{refunding ? (
				<RefundPurchaseDialog
					purchase={refunding}
					onClose={() => setRefunding(null)}
					onChanged={() => {
						setRefunding(null)
						setReloadKey((key) => key + 1)
					}}
				/>
			) : null}
		</section>
	)
}
