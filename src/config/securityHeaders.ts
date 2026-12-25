import { resolveStorageEndpoint } from './storageEndpoint.cjs'

export type SecurityHeader = {
	key: string
	value: string
}

export type SecurityHeaderEnv = {
	nodeEnv?: string
	spacesEndpoint?: string
	spacesBucket?: string
	spacesPublicBaseUrl?: string
	hstsIncludeSubDomains?: boolean
	/** Só as páginas ligam: o widget não aparece em nenhuma outra resposta. */
	turnstile?: boolean
	/** Origem das métricas, também só nas páginas. */
	analyticsOrigin?: string
}

/** Versão fixa: a CSP do Swagger libera só este caminho do CDN. */
export const SWAGGER_UI_BASE_URL = 'https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.18.2/'

/** Script e iframe do captcha (Cloudflare Turnstile). */
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com'

const PERMISSIONS_POLICY = [
	'accelerometer=()',
	'camera=()',
	'geolocation=()',
	'gyroscope=()',
	'magnetometer=()',
	'microphone=()',
	'payment=()',
	'usb=()',
	'browsing-topics=()',
].join(', ')

function uniqueOrigins(origins: string[]): string[] {
	return [...new Set(origins.filter(Boolean))]
}

function originFromUrl(value: string): string | null {
	try {
		const origin = new URL(value).origin
		return origin.startsWith('https://') || origin.startsWith('http://') ? origin : null
	} catch {
		return null
	}
}

/**
 * Hosts used for public object URLs (`https://{bucket}.{endpoint}` and the optional CDN/custom base).
 * `*.digitaloceanspaces.com` covers one extra label; regional hosts need `{bucket}.{region}.digitaloceanspaces.com`.
 */
export function spacesImageSrcOrigins(env: SecurityHeaderEnv = {}): string[] {
	const endpoint = (env.spacesEndpoint ?? process.env.SPACES_ENDPOINT ?? '').trim()
	const bucket = (env.spacesBucket ?? process.env.SPACES_BUCKET ?? '').trim()
	const publicBase = (env.spacesPublicBaseUrl ?? process.env.SPACES_PUBLIC_BASE_URL ?? '').trim()

	const origins: string[] = ['https://*.digitaloceanspaces.com']

	if (endpoint && resolveStorageEndpoint(endpoint).pathStyle) {
		origins.push(originFromUrl(endpoint) ?? '')
	} else if (endpoint) {
		origins.push(`https://${endpoint}`)
		origins.push(`https://*.${endpoint}`)
		if (bucket) {
			origins.push(`https://${bucket}.${endpoint}`)
		}
	}

	if (publicBase) {
		const origin = originFromUrl(publicBase)
		if (origin) {
			origins.push(origin)
		}
	}

	return uniqueOrigins(origins)
}

/** O envio direto (`/api/v1/files/uploads`) vai do navegador para o bucket, não para o CDN. */
function uploadConnectOrigins(env: SecurityHeaderEnv): string[] {
	const endpoint = (env.spacesEndpoint ?? process.env.SPACES_ENDPOINT ?? '').trim()
	const bucket = (env.spacesBucket ?? process.env.SPACES_BUCKET ?? '').trim()
	if (!endpoint || !bucket) return []
	const { url, pathStyle } = resolveStorageEndpoint(endpoint)
	return uniqueOrigins([originFromUrl(pathStyle ? url : `https://${bucket}.${endpoint}`) ?? ''])
}

type CspDirectives = Record<string, string[]>

function serializeCsp(directives: CspDirectives): string {
	return Object.entries(directives)
		.map(([name, sources]) => [name, ...sources].join(' '))
		.join('; ')
}

function cspDirectives(env: SecurityHeaderEnv): CspDirectives {
	const isDev = (env.nodeEnv ?? process.env.NODE_ENV) === 'development'
	const turnstile = env.turnstile ? [TURNSTILE_ORIGIN] : []
	const analytics = env.analyticsOrigin ? [env.analyticsOrigin] : []
	return {
		'default-src': ["'self'"],
		// `unsafe-inline`: o Next hidrata com scripts inline. Trocar por nonce tornaria todas as páginas dinâmicas.
		'script-src': ["'self'", "'unsafe-inline'", ...(isDev ? ["'unsafe-eval'"] : []), ...turnstile, ...analytics],
		'style-src': ["'self'", "'unsafe-inline'"],
		'img-src': ["'self'", 'data:', 'blob:', ...spacesImageSrcOrigins(env)],
		'font-src': ["'self'", 'data:'],
		'connect-src': ["'self'", ...uploadConnectOrigins(env), ...analytics, ...(isDev ? ['ws:', 'wss:'] : [])],
		'frame-src': ["'self'", ...turnstile],
		'object-src': ["'none'"],
		'base-uri': ["'self'"],
		'form-action': ["'self'"],
		'frame-ancestors': ["'none'"],
		'worker-src': ["'self'", 'blob:'],
	}
}

/** Origem nova (script, imagem, API de terceiro) entra aqui: o navegador bloqueia o que não estiver na lista. */
export function buildContentSecurityPolicy(env: SecurityHeaderEnv = {}): string {
	return serializeCsp(cspDirectives(env))
}

/** Só para a página do Swagger (`/api/docs`), que carrega a interface de `SWAGGER_UI_BASE_URL`. */
export function buildSwaggerHeaders(env: SecurityHeaderEnv = {}): SecurityHeader[] {
	const directives = cspDirectives(env)
	directives['script-src'].push(SWAGGER_UI_BASE_URL)
	directives['style-src'].push(SWAGGER_UI_BASE_URL)
	return withCsp(buildSecurityHeaders(env), serializeCsp(directives))
}

function withCsp(headers: SecurityHeader[], value: string): SecurityHeader[] {
	return headers.map((header) => (header.key === 'Content-Security-Policy' ? { ...header, value } : header))
}

/**
 * Variante para páginas estáticas que o `error-guard.js` embute em iframe do mesmo site (`/error.html`):
 * troca `DENY`/`frame-ancestors 'none'` por `SAMEORIGIN`/`frame-ancestors 'self'`. O resto da política é mantido.
 */
export function buildSameOriginFrameableHeaders(env: SecurityHeaderEnv = {}): SecurityHeader[] {
	const csp = serializeCsp({ ...cspDirectives(env), 'frame-ancestors': ["'self'"] })
	return withCsp(buildSecurityHeaders(env), csp).map((header) =>
		header.key === 'X-Frame-Options' ? { ...header, value: 'SAMEORIGIN' } : header
	)
}

/** Vão em toda resposta, pelo `next.config.ts`. O Next grava estes valores no **build**. */
export function buildSecurityHeaders(env: SecurityHeaderEnv = {}): SecurityHeader[] {
	return [
		{ key: 'X-Content-Type-Options', value: 'nosniff' },
		{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
		{ key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
		{ key: 'X-Frame-Options', value: 'DENY' },
		{ key: 'Content-Security-Policy', value: buildContentSecurityPolicy(env) },
	]
}

/**
 * Vão nas páginas, pelo `src/proxy.ts`, que lê o ambiente a cada requisição e vale mais que o `next.config.ts`. A
 * imagem Docker é construída sem saber o domínio das imagens nem se os subdomínios têm HTTPS. O HSTS fica só aqui: o
 * navegador guarda o último valor recebido, então duas origens com valores diferentes se desfariam.
 */
export function buildPageSecurityHeaders(env: SecurityHeaderEnv = {}): SecurityHeader[] {
	const headers = [{ key: 'Content-Security-Policy', value: buildContentSecurityPolicy(env) }]
	if ((env.nodeEnv ?? process.env.NODE_ENV) === 'development') return headers
	const subDomains = env.hstsIncludeSubDomains ? '; includeSubDomains' : ''
	return [...headers, { key: 'Strict-Transport-Security', value: `max-age=31536000${subDomains}` }]
}
