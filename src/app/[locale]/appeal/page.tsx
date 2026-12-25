import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { AppealPageClient } from '@/components/moderation/AppealPageClient'
import { buildDocumentMetadata } from '@/lib/build-document-metadata'

type AppealPageProps = {
	params: Promise<{ locale: string }>
	searchParams: Promise<{ token?: string | string[] }>
}

export async function generateMetadata({ params }: AppealPageProps): Promise<Metadata> {
	const { locale } = await params
	// O link é pessoal: fora dos buscadores e sem seguir como referência para outros sites.
	return { ...(await buildDocumentMetadata(locale, 'appeal')), robots: { index: false }, referrer: 'no-referrer' }
}

export default async function AppealPage({ params, searchParams }: AppealPageProps) {
	const { locale } = await params
	setRequestLocale(locale)
	const { token } = await searchParams

	return <AppealPageClient token={typeof token === 'string' ? token : ''} />
}
