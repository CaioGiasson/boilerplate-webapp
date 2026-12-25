import ipaddr from 'ipaddr.js'
import { getTrustedProxy, type TrustedProxy } from '@/config/env'

type HeaderSource = { get(name: string): string | null }

export const UNKNOWN_IP = 'unknown'

/** Cabeçalho que cada rede preenche com o IP do visitante, sobrescrevendo o que ele mandar. */
const PROXY_HEADERS: Record<Exclude<TrustedProxy, 'none'>, string> = {
	cloudflare: 'cf-connecting-ip',
	digitalocean: 'do-connecting-ip',
}

/** Tira colchetes, porta (alguns proxies mandam `192.0.2.1:4433`) e o prefixo de IPv4 mapeado. */
export function normalizeIp(ip: string): string {
	let value = ip.trim().toLowerCase()

	if (value.startsWith('[') && value.includes(']')) {
		const closing = value.indexOf(']')
		value = value.slice(1, closing)
	} else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(value)) {
		value = value.slice(0, value.lastIndexOf(':'))
	}

	return value.replace(/^::ffff:(?=\d+\.)/, '')
}

/** IPv4 mapeado em IPv6 (`::ffff:192.0.2.1`) vira IPv4. `null` quando o texto não é um IP. */
function parseIp(value: string | null | undefined): string | null {
	const text = normalizeIp(value ?? '')
	return ipaddr.isValid(text) ? ipaddr.process(text).toString() : null
}

/**
 * IP do cliente. O cabeçalho da CDN só vale quando `TRUSTED_PROXY` diz que ela está na frente: sem isso, qualquer
 * um o preenche. Nos outros casos vale o último endereço do `X-Forwarded-For`, escrito pelo proxy mais próximo do
 * app (`deploy/nginx/app.conf.example`); os anteriores vêm do cliente.
 */
export function extractClientIp(request: { headers: HeaderSource }): string {
	const proxy = getTrustedProxy()
	const fromProxy = proxy === 'none' ? null : parseIp(request.headers.get(PROXY_HEADERS[proxy]))
	return fromProxy ?? parseIp(request.headers.get('x-forwarded-for')?.split(',').at(-1)) ?? UNKNOWN_IP
}

/** Chave de limite por IP. No IPv6 o cliente costuma receber um /64 inteiro: contar por endereço não limitaria nada. */
export function rateLimitIpKey(ip: string): string {
	if (!ipaddr.IPv6.isValid(ip)) return ip
	const network = ipaddr.IPv6.networkAddressFromCIDR(`${ip}/64`)
	return `${network.toString()}/64`
}
