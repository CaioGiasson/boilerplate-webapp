import { NextRequest } from 'next/server'
import { ForbiddenError } from '@/errors'
import { assertSameOrigin } from '@/utils/csrfOrigin'

describe('assertSameOrigin', () => {
	const originalBaseUrl = process.env.APP_BASE_URL

	beforeEach(() => {
		delete process.env.APP_BASE_URL
	})

	afterAll(() => {
		if (originalBaseUrl === undefined) delete process.env.APP_BASE_URL
		else process.env.APP_BASE_URL = originalBaseUrl
	})

	describe('atrás de um proxy, com APP_BASE_URL', () => {
		function proxiedRequest(origin: string, forwardedHost = 'app.example.com') {
			return new NextRequest('http://0.0.0.0:3000/api/v1/auth/login', {
				method: 'POST',
				headers: { origin, 'x-forwarded-host': forwardedHost, 'x-forwarded-proto': 'https' },
			})
		}

		beforeEach(() => {
			process.env.APP_BASE_URL = 'https://app.example.com/'
		})

		it('aceita a origem pública', () => {
			expect(() => assertSameOrigin(proxiedRequest('https://app.example.com'))).not.toThrow()
		})

		it.each(['https://evil.example', 'http://app.example.com', 'http://0.0.0.0:3000', 'null'])(
			'rejeita %s',
			(origin) => {
				expect(() => assertSameOrigin(proxiedRequest(origin))).toThrow(ForbiddenError)
			}
		)

		it('x-forwarded-host forjado não libera a origem do atacante', () => {
			expect(() => assertSameOrigin(proxiedRequest('https://evil.example', 'evil.example'))).toThrow(
				ForbiddenError
			)
		})
	})

	it('aceita Origin igual ao da request', () => {
		const request = new NextRequest('http://localhost:3000/api/v1/auth/login', {
			method: 'POST',
			headers: { origin: 'http://localhost:3000' },
		})
		expect(() => assertSameOrigin(request)).not.toThrow()
	})

	it('rejeita Origin cruzada', () => {
		const request = new NextRequest('http://localhost:3000/api/v1/auth/login', {
			method: 'POST',
			headers: { origin: 'https://evil.example' },
		})
		expect(() => assertSameOrigin(request)).toThrow(ForbiddenError)
	})
})
