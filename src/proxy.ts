import type { NextRequest } from 'next/server'
import createMiddleware from 'next-intl/middleware'
import { getAnalyticsConfig, getHstsIncludeSubDomains, getTurnstileConfig } from '@/config/env'
import { buildPageSecurityHeaders } from '@/config/securityHeaders'
import { routing } from '@/i18n/routing'

const handleLocale = createMiddleware(routing)

export default function proxy(request: NextRequest) {
	const response = handleLocale(request)
	const headers = buildPageSecurityHeaders({
		hstsIncludeSubDomains: getHstsIncludeSubDomains(),
		// Em toda página: na navegação interna vale a CSP da primeira que abriu.
		turnstile: getTurnstileConfig() !== null,
		analyticsOrigin: getAnalyticsConfig()?.origin,
	})
	for (const { key, value } of headers) {
		response.headers.set(key, value)
	}
	return response
}

export const config = {
	matcher: ['/', '/(pt|en|es)/:path*', '/((?!api|_next|_vercel|.*\\..*).*)'],
}
