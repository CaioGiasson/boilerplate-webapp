'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { Button, Title } from '@/design-system'
import { confirmEmailChallengeRequest } from '@/lib/auth-client'
import { useAuth } from '@/components/auth/AuthProvider'
import { Link } from '@/i18n/navigation'
import type { AppLocale } from '@/constants/texts'

function VerifyEmailContent() {
	const t = useTranslations('profile')
	const locale = useLocale()
	const searchParams = useSearchParams()
	const { refresh } = useAuth()
	const token = searchParams.get('token')?.trim()
	const [result, setResult] = React.useState<'loading' | 'success' | 'error'>('loading')

	React.useEffect(() => {
		if (!token) return

		let cancelled = false
		void confirmEmailChallengeRequest({ token, locale: locale as AppLocale })
			.then(async () => {
				if (cancelled) {
					return
				}
				setResult('success')
				await refresh()
			})
			.catch(() => {
				if (!cancelled) {
					setResult('error')
				}
			})

		return () => {
			cancelled = true
		}
	}, [locale, refresh, token])

	const status = token ? result : 'error'

	return (
		<div className="mx-auto w-full max-w-md space-y-6 p-4 sm:p-6" data-testid="verify-email-page">
			<Title as="h1">{t('verifyEmailTitle')}</Title>
			{status === 'loading' ? <p className="text-sm text-muted-foreground">…</p> : null}
			{status === 'success' ? <p className="text-sm text-foreground">{t('verifyEmailSuccess')}</p> : null}
			{status === 'error' ? <p className="text-sm text-destructive">{t('verifyEmailError')}</p> : null}
			<Button asChild>
				<Link href="/profile">{t('goToProfile')}</Link>
			</Button>
		</div>
	)
}

export default function VerifyEmailPage() {
	return (
		<React.Suspense fallback={null}>
			<VerifyEmailContent />
		</React.Suspense>
	)
}
