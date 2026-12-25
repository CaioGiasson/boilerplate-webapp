import { getTranslations } from 'next-intl/server'
import { Title } from '@/design-system'
import { Link } from '@/i18n/navigation'

export async function RegistrationClosed() {
	const t = await getTranslations('auth')

	return (
		<div className="mx-auto w-full max-w-md space-y-6 p-4 sm:p-6" data-testid="registration-closed">
			<Title as="h1">{t('registerTitle')}</Title>
			<p>{t('loginRestricted')}</p>
			<Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">
				{t('loginTitle')}
			</Link>
		</div>
	)
}
