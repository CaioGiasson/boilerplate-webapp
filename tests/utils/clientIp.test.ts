import { extractClientIp, rateLimitIpKey } from '@/utils/clientIp'

const from = (headers: Record<string, string>) => extractClientIp({ headers: new Headers(headers) })

const FORGED = {
	'cf-connecting-ip': '198.51.100.1',
	'do-connecting-ip': '198.51.100.2',
	'x-real-ip': '198.51.100.3',
	'x-forwarded-for': '198.51.100.4, 203.0.113.10',
}

describe('extractClientIp', () => {
	const original = process.env.TRUSTED_PROXY

	afterEach(() => {
		if (original === undefined) delete process.env.TRUSTED_PROXY
		else process.env.TRUSTED_PROXY = original
	})

	it.each([undefined, '', 'none'])('com TRUSTED_PROXY=%s ignora o que o cliente pode mandar', (value) => {
		if (value === undefined) delete process.env.TRUSTED_PROXY
		else process.env.TRUSTED_PROXY = value
		expect(from(FORGED)).toBe('203.0.113.10')
	})

	it.each([
		['cloudflare', '198.51.100.1'],
		['digitalocean', '198.51.100.2'],
	])('com TRUSTED_PROXY=%s usa só o cabeçalho dessa rede', (value, expected) => {
		process.env.TRUSTED_PROXY = value
		expect(from(FORGED)).toBe(expected)
	})

	it.each(['cloudflare', 'digitalocean'])('com %s e sem o cabeçalho dela, usa o X-Forwarded-For', (value) => {
		process.env.TRUSTED_PROXY = value
		expect(from({ 'x-real-ip': '198.51.100.3', 'x-forwarded-for': '203.0.113.10' })).toBe('203.0.113.10')
		expect(from({ [value === 'cloudflare' ? 'cf-connecting-ip' : 'do-connecting-ip']: 'lixo' })).toBe('unknown')
	})

	it('normaliza IPv4 mapeado e IPv6, e recusa texto que não é IP', () => {
		delete process.env.TRUSTED_PROXY
		expect(from({ 'x-forwarded-for': '::ffff:192.0.2.1' })).toBe('192.0.2.1')
		expect(from({ 'x-forwarded-for': '2001:DB8:0:0::1' })).toBe('2001:db8::1')
		expect(from({ 'x-forwarded-for': '::ffff:c000:201' })).toBe('192.0.2.1')
		expect(from({ 'x-forwarded-for': '192.0.2.1:4433' })).toBe('192.0.2.1')
		expect(from({ 'x-forwarded-for': '[2001:db8::1]:443' })).toBe('2001:db8::1')
		expect(from({ 'x-forwarded-for': 'qualquer coisa' })).toBe('unknown')
		expect(from({})).toBe('unknown')
	})
})

describe('rateLimitIpKey', () => {
	it('agrupa IPv6 por /64 e mantém o IPv4', () => {
		expect(rateLimitIpKey('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1:2::/64')
		expect(rateLimitIpKey('2001:db8:1:2::9')).toBe('2001:db8:1:2::/64')
		expect(rateLimitIpKey('203.0.113.10')).toBe('203.0.113.10')
		expect(rateLimitIpKey('unknown')).toBe('unknown')
	})
})
