jest.mock('next/navigation', () => ({ usePathname: () => '/pt' }))

import { AnalyticsLoader, isSafeToMeasure } from '@/components/seo/AnalyticsLoader'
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

	it('só parâmetros de campanha são seguros: os outros podem ser um token', () => {
		expect(['', '?utm_source=x&utm_medium=y', '?gclid=1'].every(isSafeToMeasure)).toBe(true)
		expect(['?token=x', '?utm_source=x&token=y', '?returnUrl=%2F', '?t'].some(isSafeToMeasure)).toBe(false)
	})
})
