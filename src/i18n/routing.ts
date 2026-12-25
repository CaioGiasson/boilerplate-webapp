import { defineRouting } from 'next-intl/routing'
import { COOKIE_KEYS } from '@/managers/Cookies.manager'
import { DEFAULT_LOCALE, locales } from '@/constants/texts'

export const routing = defineRouting({
	locales: [...locales],
	defaultLocale: DEFAULT_LOCALE,
	localePrefix: 'always',
	// O `hreflang` sai de `src/lib/seo.ts`, só nas páginas públicas e com a origem de `APP_BASE_URL`.
	alternateLinks: false,
	localeCookie: {
		name: COOKIE_KEYS.LOCALE,
	},
})
