'use client'

import * as React from 'react'
import { usePathname } from 'next/navigation'

const SCRIPT_ID = 'analytics-script'

type TrackerPayload = Record<string, unknown>

declare global {
	interface Window {
		umami?: { track(build: (payload: TrackerPayload) => TrackerPayload): void }
	}
}

/** Só a origem de outro site. O endereço de uma página do app pode levar token. */
export function externalReferrer(referrer: string, ownOrigin: string): string {
	const origin = URL.canParse(referrer) ? new URL(referrer).origin : ''
	return origin === ownOrigin ? '' : origin
}

type AnalyticsLoaderProps = {
	scriptUrl: string
	websiteId: string
}

/**
 * Os links de senha, confirmação e recurso levam o token no endereço, e versões do Umami enviam o endereço inteiro. Por
 * isso o envio automático fica desligado, e cada visita diz só o caminho.
 */
export function AnalyticsLoader({ scriptUrl, websiteId }: AnalyticsLoaderProps) {
	const pathname = usePathname()
	const isFirstView = React.useRef(true)

	React.useEffect(() => {
		const sendView = () => {
			const referrer = isFirstView.current ? externalReferrer(document.referrer, window.location.origin) : ''
			isFirstView.current = false
			window.umami?.track((payload) => ({ ...payload, url: pathname, referrer }))
		}
		if (window.umami) {
			sendView()
			return
		}

		let script = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null
		if (!script) {
			script = document.createElement('script')
			script.id = SCRIPT_ID
			script.src = scriptUrl
			script.dataset.websiteId = websiteId
			script.dataset.autoTrack = 'false'
			script.dataset.doNotTrack = 'true'
			document.head.append(script)
		}
		const pending = script
		pending.addEventListener('load', sendView)
		return () => pending.removeEventListener('load', sendView)
	}, [pathname, scriptUrl, websiteId])

	return null
}
