import type { NextRequest } from 'next/server'
import createMiddleware from 'next-intl/middleware'
import { getHstsIncludeSubDomains } from '@/config/env'
import { buildPageSecurityHeaders } from '@/config/securityHeaders'
import { routing } from '@/i18n/routing'

const handleLocale = createMiddleware(routing)

export default function proxy(request: NextRequest) {
	const response = handleLocale(request)
	for (const { key, value } of buildPageSecurityHeaders({ hstsIncludeSubDomains: getHstsIncludeSubDomains() })) {
		response.headers.set(key, value)
	}
	return response
}

export const config = {
	matcher: ['/', '/(pt|en|es)/:path*', '/((?!api|_next|_vercel|.*\\..*).*)'],
}
