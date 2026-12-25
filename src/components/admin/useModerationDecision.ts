import * as React from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/design-system/Toast'
import { ApiClientError } from '@/lib/api-error'
import { decideModerationRequest } from '@/lib/moderation-client'

/** Envia a decisão e avisa no toast. `decide` devolve se ela foi salva. */
export function useModerationDecision() {
	const t = useTranslations('moderation')
	const { toast } = useToast()
	const [saving, setSaving] = React.useState(false)

	const decide = async (input: Parameters<typeof decideModerationRequest>[0]): Promise<boolean> => {
		setSaving(true)
		try {
			await decideModerationRequest(input)
			toast({ variant: 'success', title: t('decisionSaved') })
			return true
		} catch (error: unknown) {
			const changed = error instanceof ApiClientError && error.code === 'CASE_CHANGED'
			toast({ variant: 'error', title: t(changed ? 'caseChanged' : 'decisionFailed') })
			return false
		} finally {
			setSaving(false)
		}
	}

	return { saving, decide }
}
