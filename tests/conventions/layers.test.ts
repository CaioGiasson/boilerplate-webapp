import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.cwd()
/** Valor solto, ou número da faixa das camadas globais: `z-[60]`, `z-50`, `z-100`. */
const LOOSE_LAYER = /(?<![\w-])z-(\[|[5-9]\d|\d{3,})/

describe('camadas', () => {
	it('componentes usam a escala de globals.css, não um z-index próprio', () => {
		const files = globSync('src/**/*.{ts,tsx}', { cwd: root })
		expect(files.length).toBeGreaterThan(100)
		expect(files.filter((file) => LOOSE_LAYER.test(readFileSync(join(root, file), 'utf8')))).toEqual([])
	})

	it('a análise reconhece o valor solto', () => {
		expect(['z-[60]', 'fixed z-50', 'md:z-100'].every((classes) => LOOSE_LAYER.test(classes))).toBe(true)
		expect(['z-40', 'z-menu', 'fixed z-overlay'].some((classes) => LOOSE_LAYER.test(classes))).toBe(false)
	})

	it('a escala vai da camada de baixo para a de cima', () => {
		const css = readFileSync(join(root, 'src/app/globals.css'), 'utf8')
		const scale = [...css.matchAll(/--z-index-([\w-]+): (\d+);/g)].map(([, name, value]) => ({
			name,
			value: +value,
		}))

		expect(scale.map(({ name }) => name)).toEqual([
			'overlay',
			'menu',
			'tooltip',
			'toast',
			'app-update',
			'app-error',
		])
		expect(scale.every(({ value }, index) => index === 0 || value > scale[index - 1].value)).toBe(true)
	})

	it('o Radix tem uma só cópia do pacote que controla o que está aberto', () => {
		// Com duas, o menu fecha sem devolver o toque à página: cada cópia só conhece as próprias camadas.
		const lockfile = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
		const copies = Object.keys(lockfile.packages).filter((path) =>
			path.endsWith('node_modules/@radix-ui/react-dismissable-layer')
		)
		expect(copies).toEqual(['node_modules/@radix-ui/react-dismissable-layer'])
	})
})
