'use client'

import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import * as React from 'react'

function GoogleOAuthFlagMessagesInner() {
	const t = useTranslations('auth')
	const searchParams = useSearchParams()
	const emailChangeCancelled = searchParams.get('emailChangeCancelled') === '1'
	const googleEmailUnverified = searchParams.get('googleEmailUnverified') === '1'

	const loginRestricted = searchParams.get('loginRestricted') === '1'
	const passwordRequired = searchParams.get('googlePasswordRequired') === '1'

	if (!emailChangeCancelled && !googleEmailUnverified && !passwordRequired && !loginRestricted) {
		return null
	}

	return (
		<div className="space-y-2" data-testid="google-oauth-flags">
			{loginRestricted ? (
				<p className="text-sm text-amber-700 dark:text-amber-400" role="status">
					{t('loginRestricted')}
				</p>
			) : null}
			{passwordRequired ? (
				<p className="text-sm text-amber-700 dark:text-amber-400" role="status">
					{t('googlePasswordRequiredMessage')}
				</p>
			) : null}
			{emailChangeCancelled ? (
				<p className="text-sm text-amber-700 dark:text-amber-400" role="status">
					{t('emailChangeCancelledMessage')}
				</p>
			) : null}
			{googleEmailUnverified ? (
				<p className="text-sm text-amber-700 dark:text-amber-400" role="status">
					{t('googleEmailUnverifiedMessage')}
				</p>
			) : null}
		</div>
	)
}

export function GoogleOAuthFlagMessages() {
	return (
		<React.Suspense fallback={null}>
			<GoogleOAuthFlagMessagesInner />
		</React.Suspense>
	)
}
