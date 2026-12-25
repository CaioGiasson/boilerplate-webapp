import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AUDIT_ACTIONS } from '@/constants/audit'
import { messagesByLocale } from '@/constants/texts'

const DIRS = ['admin', 'moderation', 'store'].map((name) => resolve(__dirname, '../../src/components', name))

function lookup(root: unknown, path: string): unknown {
	return path.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], root)
}

/** `const t = useTranslations('admin')` + `t('title')` → `admin.title`. */
function literalKeys(code: string): string[] {
	return [...code.matchAll(/const (\w+) = useTranslations\('(\w+)'\)/g)].flatMap(([, name, namespace]) =>
		[...code.matchAll(new RegExp(`\\b${name}\\('([A-Za-z.]+)'`, 'g'))].map((match) => `${namespace}.${match[1]}`)
	)
}

/**
 * `useTranslations` não é tipado por chave: um `t('x')` sem catálogo só quebra em runtime. Este teste lê as
 * chaves literais usadas nas telas de admin, de moderação e da loja e exige que existam em pt, en e es.
 */
describe('chaves de i18n do painel admin e da moderação', () => {
	const keys = new Set(
		DIRS.flatMap((dir) =>
			readdirSync(dir)
				.filter((file) => /\.tsx?$/.test(file))
				.flatMap((file) => literalKeys(readFileSync(resolve(dir, file), 'utf8')))
		)
	)

	it('encontra chaves para validar', () => {
		expect(keys.size).toBeGreaterThan(60)
		expect([...keys].map((key) => key.split('.')[0])).toEqual(expect.arrayContaining(['admin', 'moderation']))
	})

	it.each(['pt', 'en', 'es'] as const)('todas as chaves literais existem em %s', (locale) => {
		const missing = [...keys].filter((key) => typeof lookup(messagesByLocale[locale], key) !== 'string')

		expect(missing).toEqual([])
	})

	it.each(['pt', 'en', 'es'] as const)('toda ação de auditoria tem rótulo em %s', (locale) => {
		const labels = messagesByLocale[locale].admin.auditActions as Record<string, string>
		const missing = AUDIT_ACTIONS.filter((action) => !labels[action.split('.').join('_')])

		expect(missing).toEqual([])
	})
})
