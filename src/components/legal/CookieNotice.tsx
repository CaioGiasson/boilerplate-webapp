'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/navigation'
import { Button } from '@/design-system'
import { useHydrated } from '@/hooks/useHydrated'

const STORAGE_KEY = 'app-cookie-notice-dismissed'

export function CookieNotice() {
	const t = useTranslations('legal')
	const hydrated = useHydrated()
	const [dismissed, setDismissed] = React.useState(false)

	if (!hydrated || dismissed || window.localStorage.getItem(STORAGE_KEY) === '1') {
		return null
	}

	return (
		<div className="sticky bottom-0 z-40 border-t border-border bg-background px-4 py-3 text-sm text-foreground">
			<p>
				{t('cookieNotice')}{' '}
				<Link href="/privacy" className="underline">
					{t('privacyLink')}
				</Link>
			</p>
			<Button
				className="mt-2"
				type="button"
				onClick={() => {
					window.localStorage.setItem(STORAGE_KEY, '1')
					setDismissed(true)
				}}
			>
				{t('cookieDismiss')}
			</Button>
		</div>
	)
}
