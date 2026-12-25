jest.mock('next/navigation', () => ({ usePathname: () => '/pt' }))

import { AnalyticsLoader, externalReferrer } from '@/components/seo/AnalyticsLoader'
import { AnalyticsScript } from '@/components/seo/AnalyticsScript'

describe('métricas', () => {
	const originalEnv = { ...process.env }

	afterEach(() => {
		process.env = { ...originalEnv }
	})

	it('sem configuração não entram na página', () => {
		delete process.env.ANALYTICS_SCRIPT_URL
		expect(AnalyticsScript()).toBeNull()

		process.env.ANALYTICS_SCRIPT_URL = 'https://metricas.example.com/script.js'
		process.env.ANALYTICS_WEBSITE_ID = 'site'
		expect(AnalyticsScript()?.type).toBe(AnalyticsLoader)
	})

	it('a página de onde a pessoa veio vira só a origem, e some se for do próprio app', () => {
		const own = 'https://app.example.com'
		expect(externalReferrer('https://busca.example.org/?q=x', own)).toBe('https://busca.example.org')
		expect(externalReferrer(`${own}/pt/reset-password?token=segredo`, own)).toBe('')
		expect(externalReferrer('', own)).toBe('')
	})
})
