/**
 * Páginas que entram nos buscadores, sem o prefixo de idioma. `''` é a home. As outras saem com `noindex`.
 * A página nova daqui usa `buildPublicPageMetadata` (`tests/conventions/publicPages.test.ts` confere).
 */
export const PUBLIC_PAGE_PATHS = ['', '/login', '/register', '/terms', '/privacy'] as const

export type PublicPagePath = (typeof PUBLIC_PAGE_PATHS)[number]
