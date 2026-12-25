import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { setRequestLocale } from 'next-intl/server'
import { StorePageClient } from '@/components/store/StorePageClient'
import { getStripeConfig } from '@/config/env'
import { buildDocumentMetadata } from '@/lib/build-document-metadata'

type StorePageProps = {
	params: Promise<{ locale: string }>
	searchParams: Promise<{ purchase?: string | string[]; subscription?: string | string[] }>
}

export async function generateMetadata({ params }: StorePageProps): Promise<Metadata> {
	const { locale } = await params
	return buildDocumentMetadata(locale, 'store')
}

export default async function StorePage({ params, searchParams }: StorePageProps) {
	const { locale } = await params
	setRequestLocale(locale)
	const { purchase, subscription } = await searchParams
	if (!getStripeConfig()) notFound()

	return (
		<StorePageClient
			returnedPurchaseId={typeof purchase === 'string' ? purchase : undefined}
			subscriptionReturn={subscription === 'started' || subscription === 'changed' ? subscription : undefined}
		/>
	)
}
