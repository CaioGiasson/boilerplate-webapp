'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/AuthProvider'
import { AccordionSection, Button, InputPassword, useToast } from '@/design-system'
import { ApiClientError } from '@/lib/api-error'
import { unlinkGoogleRequest } from '@/lib/auth-client'

/** Só aparece com o Google vinculado. O vínculo acontece no login, em "Continuar com Google". */
export function ProfileGoogleSection() {
	const t = useTranslations('profile')
	const tValidation = useTranslations('validation')
	const { user, setUser } = useAuth()
	const { toast } = useToast()
	const [password, setPassword] = React.useState('')
	const [busy, setBusy] = React.useState(false)

	if (!user?.googleLinked) return null

	const unlink = async (event: React.FormEvent) => {
		event.preventDefault()
		setBusy(true)
		try {
			await unlinkGoogleRequest(password)
			setUser({ ...user, googleLinked: false })
			toast({ variant: 'success', title: t('googleUnlinkedToast') })
		} catch (error: unknown) {
			const wrongPassword = error instanceof ApiClientError && error.kind === 'unauthorized'
			toast({ variant: 'error', title: t(wrongPassword ? 'googleUnlinkWrongPassword' : 'googleUnlinkError') })
			setBusy(false)
		}
	}

	return (
		<AccordionSection value="google" title={t('googleAccount')} data-testid="google-accordion">
			<div className="space-y-4">
				<p className="text-sm text-muted-foreground">{t('googleAccountLinked')}</p>
				{user.hasPassword ? (
					<form className="space-y-4" onSubmit={unlink}>
						<p className="text-sm text-muted-foreground">{t('googleUnlinkHint')}</p>
						<InputPassword
							label={t('currentPassword')}
							required
							value={password}
							onChange={(event) => setPassword(event.target.value)}
							showPasswordLabel={t('showPassword')}
							hidePasswordLabel={t('hidePassword')}
							validityMessages={{ valueMissing: tValidation('currentPasswordRequired') }}
							data-testid="google-unlink-password"
						/>
						<Button type="submit" variant="outline" disabled={busy} data-testid="google-unlink-submit">
							{t('googleUnlink')}
						</Button>
					</form>
				) : (
					<p className="text-sm">{t('googleUnlinkNeedsPassword')}</p>
				)}
			</div>
		</AccordionSection>
	)
}
