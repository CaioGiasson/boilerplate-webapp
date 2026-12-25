import { NextRequest, NextResponse } from 'next/server'
import proxy from '@/proxy'

const localeResponse = jest.fn()
jest.mock('next-intl/middleware', () => ({ __esModule: true, default: () => () => localeResponse() }))
jest.mock('@/i18n/routing', () => ({ routing: {} }))

const REQUEST = new NextRequest('https://app.example/')

describe('proxy', () => {
	const originalEnv = { ...process.env }
	beforeEach(() => localeResponse.mockImplementation(() => NextResponse.next()))
	afterEach(() => {
		process.env = { ...originalEnv }
	})

	it.each([
		['true', 'max-age=31536000; includeSubDomains'],
		['false', 'max-age=31536000'],
	])('com HSTS_INCLUDE_SUBDOMAINS=%s responde "%s"', (value, expected) => {
		process.env.HSTS_INCLUDE_SUBDOMAINS = value
		expect(proxy(REQUEST).headers.get('strict-transport-security')).toBe(expected)
	})

	it('o redirecionamento de idioma mantém o destino e leva os cabeçalhos', () => {
		localeResponse.mockImplementation(() => NextResponse.redirect('https://app.example/pt'))
		process.env.SPACES_PUBLIC_BASE_URL = 'https://imagens.example'
		const response = proxy(REQUEST)
		expect(response.headers.get('location')).toBe('https://app.example/pt')
		expect(response.headers.get('content-security-policy')).toContain('https://imagens.example')
		expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000')
	})
})
