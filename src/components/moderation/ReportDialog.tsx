'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import {
	REPORT_DETAILS_MAX_LENGTH,
	REPORT_REASONS,
	type ModeratedContentType,
	type ReportReason,
} from '@/constants/moderation'
import { Button } from '@/design-system/Button'
import { Modal } from '@/design-system/Modal'
import { AppSelect } from '@/design-system/Select'
import { TextArea } from '@/design-system/TextArea'
import { useToast } from '@/design-system/Toast'
import { ApiClientError } from '@/lib/api-error'
import { reportContentRequest } from '@/lib/moderation-client'

const ERROR_KEYS = {
	ALREADY_REPORTED: 'reportAlready',
	EMAIL_NOT_VERIFIED: 'reportEmailNotVerified',
} as const

/**
 * Denúncia de um conteúdo. O template não mostra uma pessoa para outra, então nenhuma tela dele abre este diálogo:
 * use-o onde o seu app mostrar conteúdo de outras pessoas (docs/operators/moderation.md).
 */
export function ReportDialog({
	contentType,
	contentId,
	onClose,
}: {
	contentType: ModeratedContentType
	contentId: string
	onClose: () => void
}) {
	const t = useTranslations('moderation')
	const { toast } = useToast()
	const [reason, setReason] = React.useState<ReportReason>('spam')
	const [details, setDetails] = React.useState('')
	const [sending, setSending] = React.useState(false)
	const formId = React.useId()

	const onSubmit = async (event: React.FormEvent) => {
		event.preventDefault()
		setSending(true)
		try {
			await reportContentRequest({ contentType, contentId, reason, details: details.trim() || undefined })
			toast({ variant: 'success', title: t('reportSent') })
			onClose()
		} catch (error: unknown) {
			const code = error instanceof ApiClientError ? error.code : ''
			toast({ variant: 'error', title: t(ERROR_KEYS[code as keyof typeof ERROR_KEYS] ?? 'reportFailed') })
			setSending(false)
		}
	}

	return (
		<Modal
			open
			onOpenChange={onClose}
			title={t('reportTitle')}
			description={t('reportDescription')}
			closeLabel={t('close')}
			data-testid="report-dialog"
			footer={
				<>
					<Button type="button" variant="outline" onClick={onClose}>
						{t('cancel')}
					</Button>
					<Button type="submit" form={formId} disabled={sending}>
						{t('reportSubmit')}
					</Button>
				</>
			}
		>
			<form id={formId} className="flex flex-col gap-4" onSubmit={onSubmit}>
				<div className="flex flex-col gap-1.5">
					<span className="text-sm font-medium" aria-hidden>
						{t('reportReasonLabel')}
					</span>
					<AppSelect
						aria-label={t('reportReasonLabel')}
						value={reason}
						options={REPORT_REASONS.map((value) => ({ value, label: t(`reasons.${value}`) }))}
						onValueChange={(value) => setReason(value as ReportReason)}
					/>
				</div>
				<TextArea
					label={t('reportDetailsLabel')}
					maxLength={REPORT_DETAILS_MAX_LENGTH}
					value={details}
					onChange={(event) => setDetails(event.target.value)}
				/>
			</form>
		</Modal>
	)
}
