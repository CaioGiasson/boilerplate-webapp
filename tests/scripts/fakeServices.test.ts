import GoogleOAuthService from '@/services/GoogleOAuth/GoogleOAuth.service'
import StorageService from '@/services/Storage/Storage.service'

const { startFakeServices } = require('../../scripts/lib/fakeServices.cjs')

describe('serviços simulados, usados pelos serviços de verdade', () => {
	let origin: string
	let close: () => Promise<void>

	beforeAll(async () => {
		;({ origin, close } = await startFakeServices())
	})

	afterAll(() => close())

	it('imagem: grava, lê pela URL assinada e apaga', async () => {
		const storage = new StorageService({
			spacesEndpoint: origin,
			spacesBucket: 'demo',
			spacesAccessKeyId: 'demo',
			spacesSecretAccessKey: 'demo',
			spacesPublicBaseUrl: `${origin}/demo`,
			environment: 'dev',
		})
		await storage.upload({ key: 'dono/foto.webp', buffer: Buffer.from('imagem'), contentType: 'image/webp' })

		const url = await storage.getPresignedGetUrl('dono/foto.webp', 60)
		expect(url.startsWith(`${origin}/demo/dono/foto.webp?`)).toBe(true)
		const found = await fetch(url)
		expect(found.headers.get('content-type')).toBe('image/webp')
		expect(await found.text()).toBe('imagem')

		await storage.deleteObject('dono/foto.webp')
		expect((await fetch(url)).status).toBe(404)
	})

	it('Google: a conta escolhida volta para o app com o state', async () => {
		const service = new GoogleOAuthService({
			clientId: 'demo',
			clientSecret: 'demo',
			redirectUri: 'http://localhost:3200/callback',
			timeoutMs: 1000,
			fakeUrl: `${origin}/google`,
		})
		const authorize = new URL(service.buildAuthorizeUrl('estado'))
		expect(authorize.origin).toBe(origin)
		expect((await fetch(authorize)).status).toBe(200)

		authorize.pathname = '/google/choose'
		authorize.searchParams.set('email', 'marina@example.test')
		const chosen = await fetch(authorize, { redirect: 'manual' })
		const callback = new URL(chosen.headers.get('location')!)
		expect(callback.searchParams.get('state')).toBe('estado')

		const { accessToken } = await service.exchangeCode(callback.searchParams.get('code')!)
		expect(await service.fetchUserInfo(accessToken)).toMatchObject({
			email: 'marina@example.test',
			emailVerified: true,
		})
	})

	it('Google: não devolve o navegador para um site de fora', async () => {
		const query = new URLSearchParams({ email: 'a@example.test', redirect_uri: 'https://fora.example/' })
		expect((await fetch(`${origin}/google/choose?${query}`, { redirect: 'manual' })).status).toBe(400)
	})

	it('e-mail: aparece na caixa de entrada com link e sem HTML do remetente', async () => {
		await fetch(`${origin}/v3/smtp/email`, {
			method: 'POST',
			body: JSON.stringify({
				to: [{ email: 'a@example.test' }],
				subject: '<script>',
				textContent: 'Abra http://localhost:3200/x?token=1&b=2',
			}),
		})

		const [message] = await (await fetch(`${origin}/messages`)).json()
		expect(message).toMatchObject({ to: ['a@example.test'], subject: '<script>' })
		const inbox = await (await fetch(origin)).text()
		expect(inbox).toContain('<a href="http://localhost:3200/x?token=1&#38;b=2">')
		expect(inbox).not.toContain('<script>')
	})

	it('mostra o e-mail em HTML isolado da página', async () => {
		await fetch(`${origin}/v3/smtp/email`, {
			method: 'POST',
			body: JSON.stringify({
				to: [{ email: 'a@example.test' }],
				subject: 'x',
				htmlContent: '<b title="a">oi</b>',
				textContent: 'oi',
			}),
		})

		const inbox = await (await fetch(origin)).text()
		expect(inbox).toContain(
			'sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="&#60;b title=&#34;a&#34;&#62;oi&#60;/b&#62;"'
		)
	})
})
