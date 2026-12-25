'use client'

import * as React from 'react'
import { usePathname } from 'next/navigation'

const SCRIPT_ID = 'analytics-script'
const CAMPAIGN_PARAM = /^(utm_\w+|gclid|fbclid)$/

/** Os links de senha, confirmação e recurso levam o token na busca: só os parâmetros de campanha são sabidamente seguros. */
export function isSafeToMeasure(search: string): boolean {
	return [...new URLSearchParams(search).keys()].every((name) => CAMPAIGN_PARAM.test(name))
}

type AnalyticsLoaderProps = {
	scriptUrl: string
	websiteId: string
}

/**
 * O Umami 2 envia o primeiro endereço inteiro, mesmo com `data-exclude-search`. Por isso o script só entra numa página
 * sem parâmetros sensíveis; quem chega por um link desses passa a contar na navegação seguinte.
 */
export function AnalyticsLoader({ scriptUrl, websiteId }: AnalyticsLoaderProps) {
	const pathname = usePathname()

	React.useEffect(() => {
		if (document.getElementById(SCRIPT_ID) || !isSafeToMeasure(window.location.search)) return
		const script = document.createElement('script')
		script.id = SCRIPT_ID
		script.src = scriptUrl
		script.dataset.websiteId = websiteId
		script.dataset.excludeSearch = 'true'
		script.dataset.excludeHash = 'true'
		script.dataset.doNotTrack = 'true'
		document.head.append(script)
	}, [pathname, scriptUrl, websiteId])

	return null
}
