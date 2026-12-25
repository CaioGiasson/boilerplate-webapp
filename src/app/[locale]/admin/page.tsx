import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { AdminPageClient } from '@/components/admin/AdminPageClient'
import { getStripeConfig } from '@/config/env'
import { buildDocumentMetadata } from '@/lib/build-document-metadata'
import { FEATURE_FLAGS, isFeatureActive } from '@/managers/FeatureFlag.manager'

type AdminPageProps = {
	params: Promise<{ locale: string }>
	searchParams: Promise<{ tab?: string | string[] }>
}

export async function generateMetadata({ params }: AdminPageProps): Promise<Metadata> {
	const { locale } = await params
	return buildDocumentMetadata(locale, 'admin')
}

export default async function AdminPage({ params, searchParams }: AdminPageProps) {
	const { locale } = await params
	setRequestLocale(locale)
	const { tab } = await searchParams
	const moderationEnabled = await isFeatureActive(FEATURE_FLAGS.MODERATION_ENABLED)

	return (
		<AdminPageClient
			moderationEnabled={moderationEnabled}
			billingEnabled={getStripeConfig() !== null}
			initialTab={typeof tab === 'string' ? tab : undefined}
		/>
	)
}
