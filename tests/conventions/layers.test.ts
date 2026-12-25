import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cn } from '@/lib/utils'

const root = process.cwd()
/** Valor solto, ou número acima de 40: `z-[60]`, `z-50`, `z-(--x)`, `[z-index:99]`, `zIndex: 99`. */
const LOOSE_LAYER = /(?<![\w-])z-(\[|\(|4[1-9]|[5-9]\d|\d{3,})|\[z-index:|zIndex:\s*['"]?(4[1-9]|[5-9]\d|\d{3,})/

describe('camadas', () => {
	it('componentes usam a escala de globals.css, não um z-index próprio', () => {
		const files = globSync('src/**/*.{ts,tsx}', { cwd: root })
		expect(files.length).toBeGreaterThan(100)
		expect(files.filter((file) => LOOSE_LAYER.test(readFileSync(join(root, file), 'utf8')))).toEqual([])
	})

	it('a análise reconhece o valor solto', () => {
		const loose = ['z-[60]', 'fixed z-50', 'md:z-100', 'z-45', 'z-(--x)', '[z-index:99]', 'zIndex: 9999']
		expect(loose.filter((classes) => !LOOSE_LAYER.test(classes))).toEqual([])
		expect(['z-40', 'z-menu', 'fixed z-overlay', "zIndex: '20'"].some((classes) => LOOSE_LAYER.test(classes))).toBe(
			false
		)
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

	it('cn troca uma camada pela outra', () => {
		expect(cn('z-menu', 'z-tooltip')).toBe('z-tooltip')
		expect(cn('z-menu', 'z-10')).toBe('z-10')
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
