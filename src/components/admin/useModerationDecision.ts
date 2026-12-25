import * as React from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/design-system/Toast'
import { ApiClientError } from '@/lib/api-error'
import { decideModerationRequest } from '@/lib/moderation-client'

const ERROR_TEXT = {
	CASE_CHANGED: 'caseChanged',
	ADMIN_NOT_BANNABLE: 'adminNotBannable',
	MODERATION_DISABLED: 'moderationDisabled',
} as const

/** Envia a decisão e avisa no toast. */
export function useModerationDecision() {
	const t = useTranslations('moderation')
	const { toast } = useToast()
	const [saving, setSaving] = React.useState(false)

	const decide = async (
		input: Parameters<typeof decideModerationRequest>[0]
	): Promise<'saved' | 'changed' | 'failed'> => {
		setSaving(true)
		try {
			await decideModerationRequest(input)
			toast({ variant: 'success', title: t('decisionSaved') })
			return 'saved'
		} catch (error: unknown) {
			const code = error instanceof ApiClientError ? error.code : undefined
			toast({ variant: 'error', title: t(ERROR_TEXT[code as keyof typeof ERROR_TEXT] ?? 'decisionFailed') })
			return code === 'CASE_CHANGED' ? 'changed' : 'failed'
		} finally {
			setSaving(false)
		}
	}

	return { saving, decide }
}
