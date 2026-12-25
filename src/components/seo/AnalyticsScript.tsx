import { getAnalyticsConfig } from '@/config/env'
import { AnalyticsLoader } from '@/components/seo/AnalyticsLoader'

/** Métricas sem cookies (Umami, opcional). Sem `ANALYTICS_*` nada é carregado. */
export function AnalyticsScript() {
	const analytics = getAnalyticsConfig()
	if (!analytics) return null
	return <AnalyticsLoader scriptUrl={analytics.scriptUrl} websiteId={analytics.websiteId} />
}
