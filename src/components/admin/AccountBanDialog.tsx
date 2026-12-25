'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { useModerationDecision } from '@/components/admin/useModerationDecision'
import { DECISION_REASON_MAX_LENGTH } from '@/constants/moderation'
import { Button } from '@/design-system/Button'
import { Modal } from '@/design-system/Modal'
import { TextArea } from '@/design-system/TextArea'
import type { AdminUserRow } from '@/lib/auth-client'

/** Bane ou desfaz o banimento direto da lista de usuários, sem denúncia. */
export function AccountBanDialog({
	user,
	onClose,
	onDecided,
}: {
	user: AdminUserRow
	onClose: () => void
	onDecided: (banned: boolean) => void
}) {
	const t = useTranslations('moderation')
	const { saving, decide } = useModerationDecision()
	const [reason, setReason] = React.useState('')
	const formId = React.useId()

	const onSubmit = async (event: React.FormEvent) => {
		event.preventDefault()
		const decision = user.banned ? 'restore' : 'remove'
		const outcome = await decide({ contentType: 'account', contentId: user.id, decision, reason })
		if (outcome === 'saved') onDecided(!user.banned)
	}

	return (
		<Modal
			open
			onOpenChange={onClose}
			title={t(user.banned ? 'unbanTitle' : 'banTitle', { nickname: user.nickname })}
			description={t(user.banned ? 'unbanDescription' : 'banDescription')}
			closeLabel={t('close')}
			data-testid="account-ban-dialog"
			footer={
				<>
					<Button type="button" variant="outline" onClick={onClose}>
						{t('cancel')}
					</Button>
					<Button
						type="submit"
						form={formId}
						variant={user.banned ? 'default' : 'destructive'}
						disabled={saving || !reason.trim()}
					>
						{t(user.banned ? 'unban' : 'ban')}
					</Button>
				</>
			}
		>
			<form id={formId} onSubmit={onSubmit}>
				<TextArea
					label={t('reasonLabel')}
					hint={t('reasonHint')}
					required
					maxLength={DECISION_REASON_MAX_LENGTH}
					value={reason}
					onChange={(event) => setReason(event.target.value)}
				/>
			</form>
		</Modal>
	)
}
