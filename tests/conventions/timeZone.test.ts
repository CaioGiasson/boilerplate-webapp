import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** `Intl.DateTimeFormat` com o fuso escrito é permitido: é o caso das datas em UTC da exclusão de conta. */
const MACHINE_TIME_ZONE =
	/\.toLocale(Date|Time)String\(|new Date\([^)]*\)\.toLocaleString\(|DateTimeFormat\((?![^)]*timeZone)/

describe('fuso das datas', () => {
	it('data na tela sai do useFormatter do next-intl, não do fuso de quem renderiza', () => {
		const root = process.cwd()
		const files = globSync('src/**/*.{ts,tsx}', { cwd: root })
		expect(files.filter((file) => MACHINE_TIME_ZONE.test(readFileSync(join(root, file), 'utf8')))).toEqual([])
	})

	it('a análise reconhece os dois casos', () => {
		const machine = ['date.toLocaleDateString()', 'new Date(iso).toLocaleString(locale)', 'DateTimeFormat(locale)']
		expect(machine.filter((code) => !MACHINE_TIME_ZONE.test(code))).toEqual([])
		const fixed = ["DateTimeFormat(tag, {\n\ttimeZone: 'UTC',\n})", 'bytes.toLocaleString(locale)']
		expect(fixed.filter((code) => MACHINE_TIME_ZONE.test(code))).toEqual([])
	})
})
