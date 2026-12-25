import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** `Intl.DateTimeFormat` com o fuso escrito é permitido: é o caso das datas em UTC da exclusão de conta. */
const MACHINE_TIME_ZONE = /\.toLocale(Date|Time)?String\(|DateTimeFormat\((?![\s\S]{0,200}?timeZone:)/
/** Formata número, não data. */
const NUMBERS_ONLY = 'src/utils/formatStorage.ts'

describe('fuso das datas', () => {
	it('data na tela sai do useFormatter do next-intl, não do fuso de quem renderiza', () => {
		const root = process.cwd()
		const files = globSync('src/**/*.{ts,tsx}', { cwd: root })
		const machine = files.filter((file) => MACHINE_TIME_ZONE.test(readFileSync(join(root, file), 'utf8')))
		expect(machine).toEqual([NUMBERS_ONLY])
	})

	it('a análise reconhece os dois casos', () => {
		const machine = ['date.toLocaleDateString()', 'date.toLocaleString(locale)', 'DateTimeFormat(locale)']
		expect(machine.filter((code) => !MACHINE_TIME_ZONE.test(code))).toEqual([])
		const fixed = ["DateTimeFormat(getTag(locale), {\n\ttimeZone: 'UTC',\n})"]
		expect(fixed.filter((code) => MACHINE_TIME_ZONE.test(code))).toEqual([])
	})
})
