import { channel } from 'node:diagnostics_channel'
import { isAllowedHealthRequest, markLocalRequests } from '@/utils/healthAccess'
import { isExampleEndpointEnabled } from '@/utils/exampleEndpoint'

/** Passa a requisição pelo mesmo canal que o servidor HTTP do Node usa. */
function arrive(
	remoteAddress: string,
	headers: Record<string, string> = {},
	url = '/api/health'
): { headers: Headers } {
	const request = { url, headers: { host: 'localhost:3000', ...headers }, socket: { remoteAddress } }
	channel('http.server.request.start').publish({ request })
	return { headers: new Headers(request.headers) }
}

describe('healthAccess', () => {
	const originalEnv = { ...process.env }

	beforeAll(() => {
		expect(isAllowedHealthRequest(arrive('127.0.0.1'))).toBe(false)
		markLocalRequests()
	})
	beforeEach(() => {
		delete process.env.HEALTHCHECK_TOKEN
		delete process.env.HEALTH_TOKEN
	})
	afterAll(() => {
		process.env = { ...originalEnv }
	})

	it.each(['127.0.0.1', '127.0.1.1', '::1', '::ffff:127.0.0.1'])('aceita conexão direta de %s', (ip) => {
		expect(isAllowedHealthRequest(arrive(ip))).toBe(true)
	})

	it.each(['203.0.113.10', '10.0.0.1', '::ffff:172.17.0.1', '127.example'])('recusa conexão de %s', (ip) => {
		expect(isAllowedHealthRequest(arrive(ip))).toBe(false)
	})

	it.each([
		'x-forwarded-for',
		'x-forwarded-proto',
		'x-real-ip',
		'cf-connecting-ip',
		'do-connecting-ip',
		'forwarded',
		'via',
	])('recusa conexão local que traz %s: quem está na máquina é o proxy', (name) => {
		expect(isAllowedHealthRequest(arrive('127.0.0.1', { [name]: '127.0.0.1' }))).toBe(false)
	})

	it.each(['127.0.0.1:3000', '[::1]:3000', 'localhost'])('aceita o Host %s', (host) => {
		expect(isAllowedHealthRequest(arrive('127.0.0.1', { host }))).toBe(true)
	})

	it.each(['evil.example', 'localhost.evil.example', '127.0.0.1.evil.example:3000', ''])(
		'recusa conexão local com o Host "%s" (DNS rebinding)',
		(host) => {
			expect(isAllowedHealthRequest(arrive('127.0.0.1', { host }))).toBe(false)
		}
	)

	it('a marca só entra nas rotas de healthcheck', () => {
		expect(arrive('127.0.0.1', {}, '/api/v1/auth/me').headers.has('x-app-local-request')).toBe(false)
	})

	it('a marca enviada de fora não vale', () => {
		expect(isAllowedHealthRequest(arrive('203.0.113.10', { 'x-app-local-request': 'true' }))).toBe(false)
	})

	it('aceita o token de qualquer lugar, só pelos cabeçalhos', () => {
		process.env.HEALTHCHECK_TOKEN = 'probe-secret'
		const from = (headers: Record<string, string>) => isAllowedHealthRequest(arrive('203.0.113.10', headers))
		expect(from({ 'x-healthcheck-token': 'probe-secret' })).toBe(true)
		expect(from({ authorization: 'Bearer probe-secret' })).toBe(true)
		expect(from({ 'x-healthcheck-token': 'wrong' })).toBe(false)
		expect(from({})).toBe(false)
	})

	it('token vazio não abre o acesso remoto', () => {
		process.env.HEALTHCHECK_TOKEN = '   '
		expect(isAllowedHealthRequest(arrive('203.0.113.10', { 'x-healthcheck-token': '   ' }))).toBe(false)
	})
})

describe('isExampleEndpointEnabled', () => {
	it('fica desligado em production', () => {
		expect(isExampleEndpointEnabled('production')).toBe(false)
	})

	it('fica ligado em development e test', () => {
		expect(isExampleEndpointEnabled('development')).toBe(true)
		expect(isExampleEndpointEnabled('test')).toBe(true)
		expect(isExampleEndpointEnabled(undefined)).toBe(true)
	})
})
