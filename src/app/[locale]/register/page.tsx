import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { getTurnstileConfig } from '@/config/env'
import { RegistrationClosed } from '@/components/auth/RegistrationClosed'
import { getDependencies } from '@/container/dependencies'
import { RegisterForm } from '@/components/auth/RegisterForm'
import { buildPublicPageMetadata } from '@/lib/seo'

type RegisterPageProps = {
	params: Promise<{ locale: string }>
}

export async function generateMetadata({ params }: RegisterPageProps): Promise<Metadata> {
	const { locale } = await params
	const t = await getTranslations({ locale, namespace: 'publicPages' })
	return buildPublicPageMetadata({
		locale,
		path: '/register',
		title: t('registerTitle'),
		description: t('registerDescription'),
	})
}

export default async function RegisterPage() {
	const { open } = await getDependencies().getRegistrationStatusUseCase.run()
	if (!open) return <RegistrationClosed />

	return <RegisterForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
