import type { Metadata } from 'next'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { HomePageClient } from '@/components/home/HomePageClient'
import { JsonLd } from '@/components/seo/JsonLd'
import { buildPublicPageMetadata, buildSiteStructuredData } from '@/lib/seo'

type HomePageProps = {
	params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: HomePageProps): Promise<Metadata> {
	const { locale } = await params
	const t = await getTranslations({ locale, namespace: 'publicPages' })
	return buildPublicPageMetadata({ locale, path: '', description: t('homeDescription') })
}

export default async function HomePage({ params }: HomePageProps) {
	const { locale } = await params
	setRequestLocale(locale)

	const t = await getTranslations('publicPages')

	return (
		<>
			<JsonLd data={buildSiteStructuredData(locale, t('homeDescription'))} />
			<HomePageClient />
		</>
	)
}
