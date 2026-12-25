import type { Metadata } from 'next'
import { getAppBaseUrl } from '@/config/env'
import { APP_NAME } from '@/constants/app'
import type { PublicPagePath } from '@/constants/publicPages'
import { locales, type AppLocale } from '@/constants/texts'
import { documentTitleForPage } from '@/lib/document-title'

export function publicPageUrl(locale: string, path: PublicPagePath): string {
	return `${getAppBaseUrl()}/${locale}${path}`
}

/** `x-default` é o endereço sem idioma, que o app redireciona para o idioma do navegador. */
export function publicPageLanguages(path: PublicPagePath): Record<AppLocale | 'x-default', string> {
	const byLocale = Object.fromEntries(locales.map((locale) => [locale, publicPageUrl(locale, path)]))
	return { ...(byLocale as Record<AppLocale, string>), 'x-default': `${getAppBaseUrl()}${path || '/'}` }
}

type PublicPageMetadata = {
	locale: string
	path: PublicPagePath
	/** Sem título, vale o nome do app. */
	title?: string
	description: string
}

/** Metadados de página pública. As outras herdam o `noindex` do layout de `[locale]`. */
export function buildPublicPageMetadata({ locale, path, title, description }: PublicPageMetadata): Metadata {
	const url = publicPageUrl(locale, path)
	const documentTitle = documentTitleForPage(title)
	return {
		title: documentTitle,
		description,
		robots: { index: true, follow: true },
		alternates: { canonical: url, languages: publicPageLanguages(path) },
		openGraph: {
			siteName: APP_NAME,
			type: 'website',
			title: documentTitle,
			description,
			url,
			images: [`${getAppBaseUrl()}/pwa-512.png`],
		},
		twitter: { card: 'summary' },
	}
}

/** Dados estruturados da home (schema.org): quem publica o site e qual é o site. */
export function buildSiteStructuredData(locale: string, description: string) {
	const baseUrl = getAppBaseUrl()
	const organizationId = `${baseUrl}/#organization`
	return {
		'@context': 'https://schema.org',
		'@graph': [
			{
				'@type': 'Organization',
				'@id': organizationId,
				name: APP_NAME,
				url: baseUrl,
				logo: `${baseUrl}/pwa-512.png`,
			},
			{
				'@type': 'WebSite',
				'@id': `${baseUrl}/#website`,
				name: APP_NAME,
				url: publicPageUrl(locale, ''),
				description,
				inLanguage: locale,
				publisher: { '@id': organizationId },
			},
		],
	}
}
