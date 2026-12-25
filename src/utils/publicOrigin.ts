import { NextRequest } from 'next/server'

/**
 * Origem do app como o navegador a vê. Vem de `APP_BASE_URL`, nunca de `x-forwarded-host`, que o cliente pode forjar.
 * Sem a variável (só em desenvolvimento; o boot de produção a exige) vale a origem da própria request.
 */
export function getPublicOrigin(request: NextRequest): string {
	const configured = process.env.APP_BASE_URL?.trim()
	return configured ? new URL(configured).origin : request.nextUrl.origin
}
