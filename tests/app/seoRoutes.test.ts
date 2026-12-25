import robots from '@/app/robots'
import sitemap from '@/app/sitemap'
import { GET as getIndexNowKeyFile } from '@/app/indexnow-key/[key]/route'
import { PUBLIC_PAGE_PATHS } from '@/constants/publicPages'
import { locales } from '@/constants/texts'
import { buildPublicPageMetadata, buildSiteStructuredData } from '@/lib/seo'

const originalEnv = { ...process.env }

beforeEach(() => {
	process.env.APP_BASE_URL = 'https://app.example.com/'
	delete process.env.INDEXNOW_KEY
})

afterAll(() => {
	process.env = originalEnv
})

describe('robots e sitemap', () => {
	it('robots bloqueia /api/ e aponta para o sitemap na origem configurada', () => {
		expect(robots()).toEqual({
			rules: { userAgent: '*', allow: '/', disallow: ['/api/'] },
			sitemap: 'https://app.example.com/sitemap.xml',
		})
	})

	it('sitemap lista cada página pública em cada idioma, com as alternativas', () => {
		const entries = sitemap()

		expect(entries).toHaveLength(PUBLIC_PAGE_PATHS.length * locales.length)
		expect(entries.map(({ url }) => url)).toContain('https://app.example.com/en/terms')
		for (const { alternates } of entries) {
			expect(Object.keys(alternates?.languages ?? {})).toEqual([...locales, 'x-default'])
		}
	})
})

describe('metadados das páginas públicas', () => {
	it('abrem a página aos buscadores, com o endereço único e as alternativas de idioma', () => {
		const metadata = buildPublicPageMetadata({ locale: 'en', path: '/terms', title: 'Terms', description: 'x' })

		expect(metadata.robots).toEqual({ index: true, follow: true })
		expect(metadata.alternates?.canonical).toBe('https://app.example.com/en/terms')
		expect(metadata.alternates?.languages).toMatchObject({
			pt: 'https://app.example.com/pt/terms',
			'x-default': 'https://app.example.com/terms',
		})
	})

	it('os dados estruturados usam a origem configurada', () => {
		const [organization, site] = buildSiteStructuredData('pt', 'Resumo')['@graph']

		expect(organization.url).toBe('https://app.example.com')
		expect(site).toMatchObject({ url: 'https://app.example.com/pt', inLanguage: 'pt', description: 'Resumo' })
	})
})

describe('arquivo da chave do IndexNow', () => {
	const read = (key: string) =>
		getIndexNowKeyFile(new Request('https://app.example.com/'), { params: Promise.resolve({ key }) })

	it('devolve a chave configurada, e só ela', async () => {
		expect((await read('abcdefgh12')).status).toBe(404)

		process.env.INDEXNOW_KEY = 'abcdefgh12'
		expect(await (await read('abcdefgh12')).text()).toBe('abcdefgh12')
		expect((await read('outra-chave')).status).toBe(404)
	})
})
