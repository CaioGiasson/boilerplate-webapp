'use client'

import * as React from 'react'
import { useLocale } from 'next-intl'
import { useTheme } from '@/components/theme-provider'
import { ApiClientError } from '@/lib/api-error'
import { loadTurnstile, type TurnstileApi } from '@/lib/turnstile'
import type { CaptchaAction } from '@/services/Captcha/captcha.port'

/** Código da API e do hook quando não há token, ou quando ele não vale. */
export const CAPTCHA_FAILED = 'CAPTCHA_FAILED'

/** Tempo para o widget resolver sozinho ou para a pessoa marcar a caixa. */
const TOKEN_WAIT_MS = 30_000
/** O tamanho `flexible` do Turnstile não fica menor que isto. */
const FLEXIBLE_MIN_WIDTH = 300

export type CaptchaProps = {
	/** Vem da página, lida do ambiente a cada requisição. Ausente = captcha desligado. */
	captchaSiteKey?: string
}

type Captcha = {
	/** O widget, para pôr antes do botão de enviar. `null` com o captcha desligado. */
	field: React.ReactNode
	/** Espera o token, chama `send` com ele e já pede o próximo: cada token só vale para um envio. */
	withToken: <T>(send: (captchaToken?: string) => Promise<T>) => Promise<T>
}

/** Captcha de um formulário. Desligado, `withToken` chama `send` direto e nada aparece na tela. */
export function useCaptcha(siteKey: string | undefined, action: CaptchaAction): Captcha {
	const locale = useLocale()
	const { theme } = useTheme()
	/** Em estado, e não em ref: o formulário some e volta no login com 2FA, e o widget precisa ir junto. */
	const [container, setContainer] = React.useState<HTMLDivElement | null>(null)
	const tokenRef = React.useRef('')
	const waiterRef = React.useRef<((token: string) => void) | null>(null)
	const widgetRef = React.useRef<{ api: TurnstileApi; id: string } | null>(null)
	const scriptFailedRef = React.useRef(false)
	/** Muda para montar o widget de novo depois de o script não carregar. */
	const [attempt, setAttempt] = React.useState(0)

	const settle = React.useCallback((token: string) => {
		tokenRef.current = token
		waiterRef.current?.(token)
	}, [])

	React.useEffect(() => {
		if (!siteKey || !container) return
		let cancelled = false
		scriptFailedRef.current = false
		loadTurnstile()
			.then((api) => {
				if (cancelled) return
				const id = api.render(container, {
					sitekey: siteKey,
					action,
					language: locale,
					theme,
					size: container.clientWidth < FLEXIBLE_MIN_WIDTH ? 'compact' : 'flexible',
					callback: settle,
					'expired-callback': () => {
						tokenRef.current = ''
					},
					'error-callback': () => {
						settle('')
						return true
					},
				})
				widgetRef.current = { api, id }
			})
			.catch(() => {
				if (cancelled) return
				scriptFailedRef.current = true
				settle('')
			})
		return () => {
			cancelled = true
			tokenRef.current = ''
			widgetRef.current?.api.remove(widgetRef.current.id)
			widgetRef.current = null
		}
	}, [siteKey, container, action, locale, theme, attempt, settle])

	const waitForToken = React.useCallback(async (): Promise<string> => {
		if (tokenRef.current || scriptFailedRef.current) return tokenRef.current
		return new Promise<string>((resolve) => {
			const finish = (token: string) => {
				window.clearTimeout(timer)
				waiterRef.current = null
				resolve(token)
			}
			const timer = window.setTimeout(() => finish(''), TOKEN_WAIT_MS)
			waiterRef.current = finish
		})
	}, [])

	const withToken = React.useCallback(
		async <T,>(send: (captchaToken?: string) => Promise<T>): Promise<T> => {
			if (!siteKey) return send()
			try {
				const token = await waitForToken()
				if (!token) throw new ApiClientError('Captcha was not completed', CAPTCHA_FAILED)
				return await send(token)
			} finally {
				tokenRef.current = ''
				if (widgetRef.current) widgetRef.current.api.reset(widgetRef.current.id)
				else setAttempt((current) => current + 1)
			}
		},
		[siteKey, waitForToken]
	)

	const field = siteKey ? <div ref={setContainer} className="min-h-[65px]" data-testid="captcha" /> : null
	return { field, withToken }
}
