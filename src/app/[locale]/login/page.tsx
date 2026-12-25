import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { getTurnstileConfig } from '@/config/env'
import { LoginForm } from '@/components/auth/LoginForm'
import { buildPublicPageMetadata } from '@/lib/seo'

type LoginPageProps = {
	params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: LoginPageProps): Promise<Metadata> {
	const { locale } = await params
	const t = await getTranslations({ locale, namespace: 'publicPages' })
	return buildPublicPageMetadata({
		locale,
		path: '/login',
		title: t('loginTitle'),
		description: t('loginDescription'),
	})
}

export default function LoginPage() {
	return <LoginForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
