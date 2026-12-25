import {
	SWAGGER_UI_BASE_URL,
	buildContentSecurityPolicy,
	buildPageSecurityHeaders,
	buildSameOriginFrameableHeaders,
	buildSecurityHeaders,
	buildSwaggerHeaders,
	spacesImageSrcOrigins,
} from '@/config/securityHeaders'

const production = {
	nodeEnv: 'production',
	spacesEndpoint: 'nyc3.digitaloceanspaces.com',
	spacesBucket: 'app',
	spacesPublicBaseUrl: 'https://app.nyc3.cdn.digitaloceanspaces.com',
}

function headerMap(headers: ReturnType<typeof buildSecurityHeaders>) {
	return Object.fromEntries(headers.map((header) => [header.key, header.value]))
}

describe('buildSecurityHeaders', () => {
	it('bloqueia pela CSP completa, sem versão que só relata', () => {
		const headers = headerMap(buildSecurityHeaders(production))
		expect(headers).toMatchObject({
			'X-Content-Type-Options': 'nosniff',
			'Referrer-Policy': 'strict-origin-when-cross-origin',
			'X-Frame-Options': 'DENY',
			'Content-Security-Policy': buildContentSecurityPolicy(production),
		})
		expect(headers['Permissions-Policy']).toContain('camera=()')
		expect(headers['Content-Security-Policy-Report-Only']).toBeUndefined()
	})

	it('não leva HSTS: um valor gravado no build desfaria o das páginas', () => {
		expect(headerMap(buildSecurityHeaders(production))['Strict-Transport-Security']).toBeUndefined()
	})
})

describe('buildContentSecurityPolicy', () => {
	it('restringe script, conexão e moldura', () => {
		const csp = buildContentSecurityPolicy(production)
		expect(csp).toContain("script-src 'self' 'unsafe-inline';")
		expect(csp).toContain("connect-src 'self' https://app.nyc3.digitaloceanspaces.com;")
		expect(buildContentSecurityPolicy({ nodeEnv: 'production', spacesEndpoint: '', spacesBucket: '' })).toContain(
			"connect-src 'self';"
		)
		expect(csp).toContain("frame-ancestors 'none'")
		expect(csp).toContain("object-src 'none'")
	})

	it('só libera o captcha com ele ligado, e só em script e iframe', () => {
		const origin = 'https://challenges.cloudflare.com'
		expect(buildContentSecurityPolicy(production)).not.toContain(origin)
		const directives = buildContentSecurityPolicy({ ...production, turnstile: true }).split('; ')
		expect(directives.filter((directive) => directive.includes(origin))).toEqual([
			`script-src 'self' 'unsafe-inline' ${origin}`,
			`frame-src 'self' ${origin}`,
		])
	})

	it('a origem das métricas entra só quando configurada, para baixar o script e enviar', () => {
		const analyticsOrigin = 'https://metricas.example.com'
		expect(buildContentSecurityPolicy(production)).not.toContain(analyticsOrigin)
		const directives = buildContentSecurityPolicy({ ...production, analyticsOrigin }).split('; ')
		const names = directives.filter((directive) => directive.includes(analyticsOrigin)).map((d) => d.split(' ')[0])
		expect(names).toEqual(['script-src', 'connect-src'])
	})

	it('libera as imagens do armazenamento local', () => {
		const local = { nodeEnv: 'development', spacesEndpoint: 'http://127.0.0.1:3201', spacesBucket: 'demo' }
		expect(spacesImageSrcOrigins(local)).toContain('http://127.0.0.1:3201')
	})

	it('libera as imagens do Spaces e do domínio próprio', () => {
		const origins = [
			'https://*.digitaloceanspaces.com',
			'https://app.nyc3.digitaloceanspaces.com',
			'https://*.nyc3.digitaloceanspaces.com',
			'https://app.nyc3.cdn.digitaloceanspaces.com',
		]
		expect(spacesImageSrcOrigins(production)).toEqual(expect.arrayContaining(origins))
		const csp = buildContentSecurityPolicy(production)
		expect(csp).toContain("img-src 'self' data: blob:")
		for (const origin of origins) expect(csp).toContain(origin)
	})

	it('em desenvolvimento aceita eval e WebSocket, usados pelo Next', () => {
		const csp = buildContentSecurityPolicy({ ...production, nodeEnv: 'development' })
		expect(csp).toContain("'unsafe-eval'")
		expect(csp).toContain('ws:')
	})
})

describe('buildPageSecurityHeaders', () => {
	const hsts = (env: object) =>
		headerMap(buildPageSecurityHeaders({ ...production, ...env }))['Strict-Transport-Security']

	it('HSTS só vale para subdomínios quando pedido', () => {
		expect(hsts({})).toBe('max-age=31536000')
		expect(hsts({ hstsIncludeSubDomains: false })).toBe('max-age=31536000')
		expect(hsts({ hstsIncludeSubDomains: true })).toBe('max-age=31536000; includeSubDomains')
	})

	it('sem HSTS em desenvolvimento, que roda em http', () => {
		expect(hsts({ nodeEnv: 'development', hstsIncludeSubDomains: true })).toBeUndefined()
	})
})

describe('exceções', () => {
	const normal = headerMap(buildSecurityHeaders(production))

	it('o Swagger só ganha o endereço da interface em script e estilo', () => {
		const swagger = headerMap(buildSwaggerHeaders(production))
		const without = swagger['Content-Security-Policy'].replaceAll(` ${SWAGGER_UI_BASE_URL}`, '')
		expect(without).toBe(normal['Content-Security-Policy'])
		expect(swagger['Content-Security-Policy'].split(SWAGGER_UI_BASE_URL)).toHaveLength(3)
	})

	it('/error.html troca DENY/none por SAMEORIGIN/self e mantém o resto da política', () => {
		const framed = headerMap(buildSameOriginFrameableHeaders(production))
		expect(framed).toEqual({
			...normal,
			'X-Frame-Options': 'SAMEORIGIN',
			'Content-Security-Policy': normal['Content-Security-Policy'].replace(
				"frame-ancestors 'none'",
				"frame-ancestors 'self'"
			),
		})
	})
})
