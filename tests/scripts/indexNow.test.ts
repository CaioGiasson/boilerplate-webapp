const { buildIndexNowBody, describeIndexNowStatus, readSitemapUrls } = require('../../scripts/lib/indexNow.cjs')

describe('indexNow', () => {
	it('lê os endereços do sitemap, sem as alternativas de idioma', () => {
		const xml = `<urlset><url><loc>https://app.example.com/pt?a=1&amp;b=2</loc>
<xhtml:link rel="alternate" hreflang="en" href="https://app.example.com/en" /></url></urlset>`
		expect(readSitemapUrls(xml)).toEqual(['https://app.example.com/pt?a=1&b=2'])
	})

	it('monta o envio e recusa endereço de outro domínio', () => {
		const options = { baseUrl: 'https://app.example.com', key: 'abcdefgh', urls: ['https://app.example.com/pt'] }
		expect(buildIndexNowBody(options)).toEqual({
			host: 'app.example.com',
			key: 'abcdefgh',
			keyLocation: 'https://app.example.com/abcdefgh.txt',
			urlList: ['https://app.example.com/pt'],
		})
		expect(() => buildIndexNowBody({ ...options, urls: ['https://outro.example.com/'] })).toThrow('fora de')
	})

	it('só 200 e 202 contam como recebido', () => {
		expect([200, 202].every((status) => describeIndexNowStatus(status).ok)).toBe(true)
		expect([400, 403, 422, 429, 500].some((status) => describeIndexNowStatus(status).ok)).toBe(false)
	})
})
