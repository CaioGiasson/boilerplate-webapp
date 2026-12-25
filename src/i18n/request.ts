import { getRequestConfig } from 'next-intl/server'
import { hasLocale } from 'next-intl'
import { routing } from '@/i18n/routing'
import { APP_TIME_ZONE } from '@/constants/app'
import { messagesByLocale, type AppLocale } from '@/constants/texts'

export default getRequestConfig(async ({ requestLocale }) => {
	const requested = await requestLocale
	const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale

	return {
		locale,
		messages: messagesByLocale[locale as AppLocale],
		timeZone: APP_TIME_ZONE,
	}
})
