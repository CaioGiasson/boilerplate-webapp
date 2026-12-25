import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PUBLIC_PAGE_PATHS } from '@/constants/publicPages'

const APP_DIR = join(process.cwd(), 'src/app/[locale]')

/** Caminhos que a página abre aos buscadores: o `path` passado a `buildPublicPageMetadata`. */
function openedPath(code: string): string | undefined {
	return code.match(/buildPublicPageMetadata\(\{[^}]*?\bpath: '([^']*)'/)?.[1]
}

describe('páginas nos buscadores', () => {
	it('as públicas usam os metadados públicos com o próprio caminho, e as outras ficam de fora', () => {
		const pages = globSync('**/page.tsx', { cwd: APP_DIR }).map((file) => ({
			route: file
				.replaceAll('\\', '/')
				.replace(/\/?page\.tsx$/, '')
				.replace(/^(?=.)/, '/'),
			code: readFileSync(join(APP_DIR, file), 'utf8'),
		}))
		// Rota dinâmica (`/blog/[slug]`) não cabe na lista: ver "Página com endereço dinâmico" em docs/operators/seo.md.
		const opened = pages.filter(
			({ route, code }) => code.includes('buildPublicPageMetadata(') && !route.includes('[')
		)

		expect(opened.filter(({ route, code }) => openedPath(code) !== route)).toEqual([])
		expect(opened.map(({ route }) => route).sort()).toEqual([...PUBLIC_PAGE_PATHS].sort())
	})

	it('só o layout e os metadados públicos mexem no `robots`', () => {
		const files = globSync('src/{app,lib}/**/*.{ts,tsx}', { cwd: process.cwd() })
			.map((file) => file.replaceAll('\\', '/'))
			.filter((file) => /\brobots:/.test(readFileSync(join(process.cwd(), file), 'utf8')))
			.sort()
		expect(files).toEqual(['src/app/[locale]/layout.tsx', 'src/lib/seo.ts'])
	})
})
