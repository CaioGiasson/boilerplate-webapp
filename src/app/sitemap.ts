import type { MetadataRoute } from 'next'
import { PUBLIC_PAGE_PATHS } from '@/constants/publicPages'
import { locales } from '@/constants/texts'
import { publicPageLanguages, publicPageUrl } from '@/lib/seo'

/** Lê `APP_BASE_URL` a cada requisição: sem isto a origem do build ficaria gravada no arquivo estático. */
export const dynamic = 'force-dynamic'

export default function sitemap(): MetadataRoute.Sitemap {
	return PUBLIC_PAGE_PATHS.flatMap((path) =>
		locales.map((locale) => ({
			url: publicPageUrl(locale, path),
			alternates: { languages: publicPageLanguages(path) },
		}))
	)
}
