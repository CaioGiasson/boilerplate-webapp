'use client'

import * as React from 'react'
import { TriangleAlert } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/design-system/Button'
import { Icon } from '@/design-system/Icon'
import { useAuth } from '@/components/auth/AuthProvider'

export const APP_BANNER_HEIGHT_VAR = '--app-banner-h'
/** Com o relógio do computador adiantado, a faixa zera antes de o servidor encerrar a sessão. */
const EXPIRED_RECHECK_MS = 5000

export function formatRemaining(seconds: number): string {
	const safe = Math.max(0, seconds)
	const minutes = Math.floor(safe / 60)
	const rest = safe % 60
	return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

function secondsUntil(iso: string): number {
	return Math.ceil((new Date(iso).getTime() - Date.now()) / 1000)
}

/**
 * Faixa no topo de toda tela enquanto a sessão é de impersonamento. Fica no fluxo e publica a própria altura
 * em `--app-banner-h` para o shell descontar do `100dvh`. Ao zerar o tempo, relê a sessão até o servidor encerrá-la.
 */
export function ImpersonationBanner() {
	const t = useTranslations('impersonation')
	const { user, logout, refresh } = useAuth()
	const expiresAt = user?.impersonation?.expiresAt ?? null
	const nickname = user?.nickname ?? ''
	const [remaining, setRemaining] = React.useState(() => (expiresAt ? secondsUntil(expiresAt) : 0))
	const ref = React.useRef<HTMLDivElement>(null)

	React.useEffect(() => {
		if (!expiresAt) return
		const tick = () => setRemaining(secondsUntil(expiresAt))
		tick()
		const interval = window.setInterval(tick, 1000)
		return () => window.clearInterval(interval)
	}, [expiresAt])

	const expired = remaining <= 0
	React.useEffect(() => {
		if (!expiresAt || !expired) return
		void refresh()
		const interval = window.setInterval(() => void refresh(), EXPIRED_RECHECK_MS)
		return () => window.clearInterval(interval)
	}, [expiresAt, expired, refresh])

	React.useEffect(() => {
		const root = document.documentElement
		const banner = ref.current
		if (!expiresAt || !banner) {
			root.style.removeProperty(APP_BANNER_HEIGHT_VAR)
			return
		}
		const publish = () => root.style.setProperty(APP_BANNER_HEIGHT_VAR, `${banner.offsetHeight}px`)
		publish()
		// Girar o aparelho muda a quebra de linha e a área segura, que é só `padding`.
		const observer = new ResizeObserver(publish)
		observer.observe(banner, { box: 'border-box' })
		return () => {
			observer.disconnect()
			root.style.removeProperty(APP_BANNER_HEIGHT_VAR)
		}
	}, [expiresAt])

	if (!expiresAt) return null

	return (
		<div
			ref={ref}
			role="status"
			aria-label={t('sessionActive')}
			className="flex flex-wrap items-center justify-center gap-3 bg-destructive px-4 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 text-sm text-white"
			data-testid="impersonation-banner"
		>
			<Icon icon={TriangleAlert} className="h-4 w-4" />
			<span className="font-medium">{t('banner', { nickname })}</span>
			<span className="tabular-nums">{t('remaining', { time: formatRemaining(remaining) })}</span>
			<Button type="button" size="sm" variant="secondary" onClick={() => void logout()}>
				{t('exit')}
			</Button>
		</div>
	)
}
