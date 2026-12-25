const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

export type TurnstileOptions = {
	sitekey: string
	action: string
	language: string
	theme: 'light' | 'dark'
	size: 'flexible' | 'compact'
	callback: (token: string) => void
	'expired-callback': () => void
	/** Devolver `true` diz ao widget que o erro foi tratado. */
	'error-callback': () => boolean
	'unsupported-callback': () => void
}

export type TurnstileApi = {
	render(container: HTMLElement, options: TurnstileOptions): string
	reset(widgetId: string): void
	remove(widgetId: string): void
}

declare global {
	interface Window {
		turnstile?: TurnstileApi
	}
}

let loading: Promise<TurnstileApi> | null = null

/** Baixa o script da Cloudflare na primeira tela que precisa dele. Depois de uma falha, a chamada seguinte tenta de novo. */
export function loadTurnstile(): Promise<TurnstileApi> {
	if (window.turnstile) return Promise.resolve(window.turnstile)
	loading ??= new Promise<TurnstileApi>((resolve, reject) => {
		const script = document.createElement('script')
		const fail = () => {
			loading = null
			script.remove()
			reject(new Error('Turnstile script failed to load'))
		}
		script.src = SCRIPT_URL
		script.async = true
		script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail())
		script.onerror = fail
		document.head.appendChild(script)
	})
	return loading
}
