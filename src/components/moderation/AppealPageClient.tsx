'use client'

import * as React from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { APPEAL_TEXT_MAX_LENGTH } from '@/constants/moderation'
import { Button } from '@/design-system/Button'
import { TextArea } from '@/design-system/TextArea'
import { Title } from '@/design-system/Title'
import { useToast } from '@/design-system/Toast'
import { Link } from '@/i18n/navigation'
import { ApiClientError } from '@/lib/api-error'
import { appealModerationRequest, getModerationAppealRequest, type ModerationAppealView } from '@/lib/moderation-client'

/** Mostra a decisão ao dono do conteúdo e recebe o recurso. Abre sem sessão, pelo link assinado. */
export function AppealPageClient({ token }: { token: string }) {
	const t = useTranslations('moderation')
	const tAuth = useTranslations('auth')
	const format = useFormatter()
	const { toast } = useToast()
	const [view, setView] = React.useState<ModerationAppealView | null>(null)
	const [error, setError] = React.useState<'appealInvalid' | 'appealLoadError' | null>(null)
	const [text, setText] = React.useState('')
	const [sending, setSending] = React.useState(false)

	React.useEffect(() => {
		let cancelled = false
		getModerationAppealRequest(token)
			.then((result) => {
				if (!cancelled) setView(result)
			})
			.catch((cause: unknown) => {
				if (cancelled) return
				const isInvalid = cause instanceof ApiClientError && [400, 401, 404].includes(cause.status ?? 0)
				setError(isInvalid ? 'appealInvalid' : 'appealLoadError')
			})
		return () => {
			cancelled = true
		}
	}, [token])

	const onSubmit = async (event: React.FormEvent) => {
		event.preventDefault()
		setSending(true)
		try {
			await appealModerationRequest({ token, text })
			setView((current) => current && { ...current, status: 'appealed', appealText: text.trim() })
		} catch (cause: unknown) {
			toast({ variant: 'error', title: t('appealFailed') })
			// Já recorreu em outra aba, ou a decisão mudou: mostra como ficou.
			if (cause instanceof ApiClientError && cause.code === 'APPEAL_CLOSED') {
				await getModerationAppealRequest(token).then(setView, () => undefined)
			}
		} finally {
			setSending(false)
		}
	}

	const isRemoved = view !== null && view.status !== 'dismissed'

	return (
		<div className="mx-auto w-full max-w-md space-y-6 p-4 sm:p-6" data-testid="appeal-page">
			<Title as="h1">{isRemoved ? t(`appealHeading.${view.contentType}`) : t('appealTitle')}</Title>
			{error ? (
				<p role="alert" className="text-sm text-destructive">
					{t(error)}
				</p>
			) : null}
			{!view && !error ? <p className="text-sm text-muted-foreground">{t('loading')}</p> : null}
			{view && !isRemoved ? <p className="text-sm">{t('appealNothing')}</p> : null}
			{isRemoved ? (
				<section className="space-y-1 text-sm">
					<h2 className="font-medium">{t('appealReason')}</h2>
					<p className="break-words whitespace-pre-wrap">{view.reason}</p>
					{view.decidedAt ? (
						<p className="text-xs text-muted-foreground">
							{t('appealDecidedAt', {
								date: format.dateTime(new Date(view.decidedAt), { dateStyle: 'long' }),
							})}
						</p>
					) : null}
				</section>
			) : null}
			{view?.appealText ? (
				<section className="space-y-1 text-sm">
					<h2 className="font-medium">{t('appealLabel')}</h2>
					<p className="break-words whitespace-pre-wrap">{view.appealText}</p>
				</section>
			) : null}
			<div role="status" className="text-sm empty:hidden">
				{view?.status === 'appealed' ? t('appealSent') : null}
				{view?.status === 'upheld' ? t('appealUpheld') : null}
			</div>
			{view?.status === 'removed' ? (
				<form className="space-y-4" onSubmit={onSubmit}>
					<p className="text-sm text-muted-foreground">{t('appealHint')}</p>
					<TextArea
						label={t('appealLabel')}
						required
						rows={6}
						maxLength={APPEAL_TEXT_MAX_LENGTH}
						value={text}
						onChange={(event) => setText(event.target.value)}
					/>
					<Button type="submit" className="w-full" disabled={sending || !text.trim()}>
						{t('appealSubmit')}
					</Button>
				</form>
			) : null}
			<p className="text-center text-sm">
				<Link
					href="/login"
					className="touch-target relative font-medium text-primary underline-offset-4 hover:underline"
				>
					{tAuth('backToLogin')}
				</Link>
			</p>
		</div>
	)
}
