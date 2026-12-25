'use client'

import * as React from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { ModerationCaseDialog } from '@/components/admin/ModerationCaseDialog'
import type { ModerationQueue, ModerationStatus } from '@/constants/moderation'
import { Badge, type BadgeVariant } from '@/design-system/Badge'
import { Button } from '@/design-system/Button'
import { DataTable, type DataTableColumn } from '@/design-system/DataTable'
import { EmptyState } from '@/design-system/EmptyState'
import { Pagination } from '@/design-system/Pagination'
import { AppSelect } from '@/design-system/Select'
import { listModerationCasesRequest, type ModerationCaseRow, type ModerationCasesPage } from '@/lib/moderation-client'

const STATUS_VARIANT: Record<ModerationStatus, BadgeVariant> = {
	open: 'warning',
	appealed: 'warning',
	removed: 'danger',
	upheld: 'danger',
	dismissed: 'neutral',
}

export function AdminModerationSection() {
	const t = useTranslations('moderation')
	const tAdmin = useTranslations('admin')
	const format = useFormatter()
	const [queue, setQueue] = React.useState<ModerationQueue>('pending')
	// Um cursor por página já visitada (a primeira é `undefined`): "Anterior" só desempilha.
	const [cursors, setCursors] = React.useState<Array<string | undefined>>([undefined])
	const [data, setData] = React.useState<ModerationCasesPage | null>(null)
	const [loading, setLoading] = React.useState(true)
	const [failed, setFailed] = React.useState(false)
	const [openCaseId, setOpenCaseId] = React.useState<string | null>(null)
	const [reloadKey, setReloadKey] = React.useState(0)

	const cursor = cursors[cursors.length - 1]

	React.useEffect(() => {
		let cancelled = false
		setLoading(true)
		setFailed(false)
		listModerationCasesRequest({ queue, cursor })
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
	}, [queue, cursor, reloadKey])

	const columns = React.useMemo<DataTableColumn<ModerationCaseRow>[]>(
		() => [
			{ id: 'content', header: t('columnContent'), cell: (item) => t(`contentTypes.${item.contentType}`) },
			{
				id: 'owner',
				header: t('columnOwner'),
				cell: (item) => (
					<Button
						type="button"
						variant="link"
						className="h-auto p-0"
						aria-label={t('review', { nickname: item.ownerNickname ?? t('deletedAccount') })}
						onClick={() => setOpenCaseId(item.id)}
					>
						{item.ownerNickname ?? t('deletedAccount')}
					</Button>
				),
			},
			{
				id: 'status',
				header: t('columnStatus'),
				cell: (item) => <Badge variant={STATUS_VARIANT[item.status]}>{t(`statuses.${item.status}`)}</Badge>,
			},
			{ id: 'reports', header: t('columnReports'), className: 'tabular-nums', cell: (item) => item.reportCount },
			{
				id: 'createdAt',
				header: t('columnCreated'),
				className: 'whitespace-nowrap',
				cell: (item) => format.dateTime(new Date(item.createdAt), { dateStyle: 'medium' }),
			},
		],
		[t, format]
	)

	if (failed) {
		return <p className="text-sm text-destructive">{t('loadError')}</p>
	}

	return (
		<section className="flex flex-col gap-4" aria-busy={loading} data-testid="admin-moderation">
			<h2 className="text-lg font-semibold">{t('title')}</h2>
			<p className="text-sm text-muted-foreground">{t('hint')}</p>

			<div className="max-w-sm">
				<AppSelect
					value={queue}
					options={[
						{ value: 'pending', label: t('queuePending') },
						{ value: 'removed', label: t('queueRemoved') },
						{ value: 'all', label: t('queueAll') },
					]}
					aria-label={t('queueLabel')}
					onValueChange={(value) => {
						setQueue(value as ModerationQueue)
						setCursors([undefined])
					}}
				/>
			</div>

			<DataTable
				caption={t('title')}
				columns={columns}
				rows={data?.items ?? []}
				getRowId={(item) => item.id}
				loading={loading && !data}
				emptyState={<EmptyState title={t('empty')} />}
				data-testid="admin-moderation-table"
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

			{openCaseId ? (
				<ModerationCaseDialog
					caseId={openCaseId}
					onClose={() => setOpenCaseId(null)}
					onDecided={() => {
						setOpenCaseId(null)
						setCursors([undefined])
						setReloadKey((key) => key + 1)
					}}
				/>
			) : null}
		</section>
	)
}
