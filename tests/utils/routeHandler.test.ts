import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { ConflictError, ForbiddenError, NotFoundError, TooManyRequestsError, type AppError } from '@/errors'
import { REQUEST_ID_HEADER, getClientIp, getRequestId } from '@/lib/requestContext'
import { parseApiResponse } from '@/lib/api-error'
import { registerErrorReporter } from '@/lib/errorReporter'
import { handleRoute } from '@/utils/routeHandler'

jest.mock('next/headers', () => ({ headers: jest.fn() }))
jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const mockedHeaders = headers as unknown as jest.Mock

function incoming(requestId?: string) {
	mockedHeaders.mockResolvedValue(new Headers(requestId ? { [REQUEST_ID_HEADER]: requestId } : {}))
}

describe('handleRoute', () => {
	afterEach(() => registerErrorReporter(undefined))

	it('responde com o x-request-id de entrada e o expõe ao handler', async () => {
		incoming('gateway-req-0001')
		let seen: string | undefined

		const response = await handleRoute(async () => {
			seen = getRequestId()
			return NextResponse.json({ ok: true })
		})

		expect(response.headers.get(REQUEST_ID_HEADER)).toBe('gateway-req-0001')
		expect(seen).toBe('gateway-req-0001')
	})

	it('expõe ao handler o IP do cliente (cabeçalho do proxy) e ignora quando não há IP confiável', async () => {
		mockedHeaders.mockResolvedValue(new Headers({ 'x-forwarded-for': '203.0.113.7' }))
		let seen: string | undefined
		await handleRoute(async () => {
			seen = getClientIp()
			return NextResponse.json({ ok: true })
		})
		expect(seen).toBe('203.0.113.7')

		incoming()
		await handleRoute(async () => {
			seen = getClientIp()
			return NextResponse.json({ ok: true })
		})
		expect(seen).toBeUndefined()
	})

	it('gera um id quando o de entrada é inválido', async () => {
		incoming('inválido com espaço')

		const response = await handleRoute(async () => NextResponse.json({ ok: true }))

		expect(response.headers.get(REQUEST_ID_HEADER)).toMatch(/^[0-9a-f-]{36}$/)
	})

	it('gera um id quando não há escopo de requisição (headers() lança)', async () => {
		mockedHeaders.mockRejectedValue(new Error('outside request scope'))

		const response = await handleRoute(async () => NextResponse.json({ ok: true }))

		expect(response.headers.get(REQUEST_ID_HEADER)).toMatch(/^[0-9a-f-]{36}$/)
	})

	it('AppError 4xx: corpo traz requestId e o erro não vai ao reporter', async () => {
		incoming('gateway-req-0002')
		const reporter = jest.fn()
		registerErrorReporter(reporter)

		const response = await handleRoute(async () => {
			throw new NotFoundError('Não achei')
		})

		expect(response.status).toBe(404)
		expect(response.headers.get(REQUEST_ID_HEADER)).toBe('gateway-req-0002')
		await expect(response.json()).resolves.toMatchObject({
			success: false,
			message: 'Não achei',
			requestId: 'gateway-req-0002',
		})
		expect(reporter).not.toHaveBeenCalled()
	})

	it.each<[AppError, number, string]>([
		[new ForbiddenError('x'), 403, 'FORBIDDEN'],
		[new NotFoundError('x'), 404, 'NOT_FOUND'],
		[new ConflictError('x'), 409, 'CONFLICT'],
		[new TooManyRequestsError('x'), 429, 'RATE_LIMITED'],
	])('sem código próprio, %s responde como antes, sem data', async (error, status, code) => {
		incoming('gateway-req-0004')

		const response = await handleRoute(async () => {
			throw error
		})

		expect(response.status).toBe(status)
		await expect(response.json()).resolves.toEqual({
			success: false,
			message: 'x',
			code,
			requestId: 'gateway-req-0004',
		})
	})

	it.each<[AppError, number]>([
		[new ForbiddenError('x', 'OWN_CODE', { limit: 3 }), 403],
		[new NotFoundError('x', 'OWN_CODE', { limit: 3 }), 404],
		[new ConflictError('x', 'OWN_CODE', { limit: 3 }), 409],
		[new TooManyRequestsError('x', 60, 'OWN_CODE', { limit: 3 }), 429],
	])('código próprio e data de %s chegam a quem lê a resposta com parseApiResponse', async (error, status) => {
		incoming()

		const response = await handleRoute(async () => {
			throw error
		})

		expect(response.headers.get('Retry-After')).toBe(status === 429 ? '60' : null)
		await expect(parseApiResponse(response)).rejects.toMatchObject({ status, code: 'OWN_CODE', data: { limit: 3 } })
	})

	it('erro inesperado: 500 com requestId e reportado', async () => {
		incoming('gateway-req-0003')
		const reporter = jest.fn()
		registerErrorReporter(reporter)
		const boom = new Error('boom')

		const response = await handleRoute(async () => {
			throw boom
		})

		expect(response.status).toBe(500)
		await expect(response.json()).resolves.toEqual({
			success: false,
			message: 'Internal server error',
			code: 'INTERNAL_ERROR',
			requestId: 'gateway-req-0003',
		})
		expect(reporter).toHaveBeenCalledWith(boom, { source: 'route', requestId: 'gateway-req-0003' })
	})
})
