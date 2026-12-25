import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { subscribe } from 'node:diagnostics_channel'
import type { IncomingMessage } from 'node:http'
import { NextResponse } from 'next/server'
import { normalizeIp } from '@/utils/clientIp'

/** O que um proxy acrescenta. Com qualquer um deles, a conexão local é do proxy, não de quem pediu. */
const FORWARDING_HEADERS = [
	'x-forwarded-for',
	'x-forwarded-port',
	'x-forwarded-proto',
	'x-real-ip',
	'cf-connecting-ip',
	'do-connecting-ip',
	'forwarded',
	'via',
] as const

const HEALTH_PATH = '/api/health'
const LOCAL_REQUEST_HEADER = 'x-app-local-request'
/** No `globalThis` porque a instrumentação e as rotas saem em bundles diferentes. */
const store = globalThis as typeof globalThis & { __localRequestMark?: string }

function isLoopbackIp(ip: string | undefined): boolean {
	const normalized = normalizeIp(ip ?? '')
	return normalized === '::1' || /^127(\.\d{1,3}){3}$/.test(normalized)
}

/** Um site cujo domínio passe a apontar para 127.0.0.1 leria a resposta pelo navegador de quem está na máquina. */
function hasLoopbackHost(host: string | undefined): boolean {
	const hostname = host?.replace(/:\d+$/, '').replace(/^\[(.+)\]$/, '$1')
	return hostname === 'localhost' || isLoopbackIp(hostname)
}

/**
 * Marca a requisição que chega direto da própria máquina. O Next não informa o IP da conexão às rotas e preenche o
 * `X-Forwarded-For` em todas elas, então a leitura é feita antes dele, no servidor HTTP. O valor da marca é
 * sorteado a cada início: quem manda o cabeçalho de fora não acerta.
 */
export function markLocalRequests(): void {
	if (store.__localRequestMark) return
	const mark = randomUUID()
	store.__localRequestMark = mark
	subscribe('http.server.request.start', (message) => {
		const { request } = message as { request: IncomingMessage }
		if (!request.url?.startsWith(HEALTH_PATH)) return
		const forwarded = FORWARDING_HEADERS.some((name) => request.headers[name] !== undefined)
		if (forwarded || !isLoopbackIp(request.socket.remoteAddress) || !hasLoopbackHost(request.headers.host)) return
		request.headers[LOCAL_REQUEST_HEADER] = mark
	})
}

function configuredToken(): string | null {
	return process.env.HEALTHCHECK_TOKEN?.trim() || process.env.HEALTH_TOKEN?.trim() || null
}

function providedToken(headers: Headers): string | null {
	const bearer = /^Bearer\s+(.+)$/i.exec(headers.get('authorization')?.trim() ?? '')?.[1]
	return headers.get('x-healthcheck-token')?.trim() || bearer?.trim() || null
}

function safeEqual(expected: string | null | undefined, provided: string | null): boolean {
	if (!expected || !provided) return false
	const digest = (value: string) => createHash('sha256').update(value).digest()
	return timingSafeEqual(digest(expected), digest(provided))
}

/**
 * Aceita a requisição feita direto da própria máquina, sem proxy no meio, ou com `HEALTHCHECK_TOKEN`
 * (`x-healthcheck-token` ou `Authorization: Bearer`). `Host` local é exigido, mas não basta; `X-Forwarded-For` e `?token=` não autorizam.
 */
export function isAllowedHealthRequest(request: { headers: Headers }): boolean {
	return (
		safeEqual(store.__localRequestMark, request.headers.get(LOCAL_REQUEST_HEADER)) ||
		safeEqual(configuredToken(), providedToken(request.headers))
	)
}

export function healthNotFoundResponse(): NextResponse {
	return new NextResponse(null, { status: 404 })
}
