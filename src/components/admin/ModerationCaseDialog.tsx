'use client'

import * as React from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useModerationDecision } from '@/components/admin/useModerationDecision'
import { DECISION_REASON_MAX_LENGTH, DECISION_RULES, MODERATION_DECISIONS } from '@/constants/moderation'
import { Button } from '@/design-system/Button'
import { Modal } from '@/design-system/Modal'
import { TextArea } from '@/design-system/TextArea'
import { getModerationCaseRequest, type ModerationCaseDetail } from '@/lib/moderation-client'

/** Denúncias, recurso e histórico de um caso, com as decisões que cabem na situação dele. */
export function ModerationCaseDialog({
	caseId,
	onClose,
	onDecided,
}: {
	caseId: string
	onClose: () => void
	onDecided: () => void
}) {
	const t = useTranslations('moderation')
	const format = useFormatter()
	const { saving, decide } = useModerationDecision()
	const [item, setItem] = React.useState<ModerationCaseDetail | null>(null)
	const [failed, setFailed] = React.useState(false)
	const [reason, setReason] = React.useState('')
	const [version, setVersion] = React.useState(0)

	React.useEffect(() => {
		let cancelled = false
		getModerationCaseRequest(caseId)
			.then((result) => {
				if (!cancelled) setItem(result)
			})
			.catch(() => {
				if (!cancelled) setFailed(true)
			})
		return () => {
			cancelled = true
		}
	}, [caseId, version])

	const options = item
		? MODERATION_DECISIONS.filter(
				(decision) =>
					DECISION_RULES[decision].from.includes(item.status) &&
					(item.label !== null || decision === 'dismiss')
			)
		: []

	const submit = async (decision: (typeof options)[number]) => {
		if (!item) return
		const { contentType, contentId, updatedAt } = item
		const outcome = await decide({ contentType, contentId, decision, reason, seenAt: updatedAt })
		if (outcome === 'saved') onDecided()
		if (outcome === 'changed') setVersion((current) => current + 1)
	}

	const when = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' })

	return (
		<Modal
			open
			onOpenChange={onClose}
			size="lg"
			title={item ? t('caseTitle', { nickname: item.ownerNickname ?? t('deletedAccount') }) : t('title')}
			description={
				item ? `${t(`contentTypes.${item.contentType}`)} · ${t(`statuses.${item.status}`)}` : undefined
			}
			closeLabel={t('close')}
			data-testid="moderation-case"
			footer={
				options.length > 0 ? (
					<div className="flex flex-wrap justify-end gap-2">
						{options.map((decision) => (
							<Button
								key={decision}
								type="button"
								variant={decision === 'remove' || decision === 'uphold' ? 'destructive' : 'outline'}
								disabled={saving || !reason.trim()}
								onClick={() => void submit(decision)}
							>
								{t(`decisions.${decision}`)}
							</Button>
						))}
					</div>
				) : undefined
			}
		>
			{failed ? <p className="text-sm text-destructive">{t('loadError')}</p> : null}
			{!item && !failed ? <p className="text-sm text-muted-foreground">{t('loading')}</p> : null}
			{item ? (
				<div className="flex flex-col gap-5 text-sm">
					{item.label === null ? <p className="text-muted-foreground">{t('contentGone')}</p> : null}
					{item.appealText ? (
						<section>
							<h3 className="font-medium">{t('appealTitle')}</h3>
							<p className="mt-1 break-words whitespace-pre-wrap">{item.appealText}</p>
						</section>
					) : null}
					{item.reports.length > 0 ? (
						<section>
							<h3 className="font-medium">{t('reportsTitle', { count: item.reportCount })}</h3>
							<ul className="mt-1 divide-y divide-border">
								{item.reports.map((report) => (
									<li key={report.id} className="py-2">
										<p>{t(`reasons.${report.reason}`)}</p>
										{report.details ? (
											<p className="break-words whitespace-pre-wrap">{report.details}</p>
										) : null}
										<p className="text-xs text-muted-foreground">
											{report.reporterNickname ?? t('deletedAccount')} · {when(report.createdAt)}
										</p>
									</li>
								))}
							</ul>
						</section>
					) : null}
					{item.decisions.length > 0 ? (
						<section>
							<h3 className="font-medium">{t('historyTitle')}</h3>
							<ul className="mt-1 divide-y divide-border">
								{item.decisions.map((decision) => (
									<li key={decision.createdAt} className="py-2">
										<p>{t(`decisions.${decision.decision}`)}</p>
										<p className="break-words whitespace-pre-wrap">{decision.reason}</p>
										<p className="text-xs text-muted-foreground">
											{t('decidedBy', {
												nickname: decision.adminNickname ?? t('deletedAccount'),
											})}{' '}
											· {when(decision.createdAt)}
										</p>
									</li>
								))}
							</ul>
						</section>
					) : null}
					{options.length > 0 ? (
						<TextArea
							label={t('reasonLabel')}
							hint={t('reasonHint')}
							maxLength={DECISION_REASON_MAX_LENGTH}
							value={reason}
							onChange={(event) => setReason(event.target.value)}
						/>
					) : null}
				</div>
			) : null}
		</Modal>
	)
}
