import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** No celular `vh` conta a área atrás da barra do navegador, e o fim da tela some. `dvh` acompanha a barra. */
const STATIC_HEIGHT = /\d(vh|vmin|vmax)\b|\b(min-|max-)?h-screen\b/

describe('altura da tela', () => {
	it('usa dvh', () => {
		const root = process.cwd()
		const files = globSync('src/**/*.{ts,tsx,css}', { cwd: root })
		expect(files.filter((file) => STATIC_HEIGHT.test(readFileSync(join(root, file), 'utf8')))).toEqual([])
	})

	it('a análise reconhece os dois casos', () => {
		expect(['h-screen', 'min-h-screen', 'min-h-[50vh]'].filter((code) => !STATIC_HEIGHT.test(code))).toEqual([])
		expect(['min-h-dvh', 'h-[calc(100dvh-1rem)]'].filter((code) => STATIC_HEIGHT.test(code))).toEqual([])
	})
})
