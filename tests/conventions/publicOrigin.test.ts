import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const ALLOWED = 'src/utils/publicOrigin.ts'

describe('origem pública', () => {
	// Atrás de proxy, a origem da request é a interna (0.0.0.0:3000) e o x-forwarded-host pode ser forjado.
	it('só getPublicOrigin lê a origem da request', () => {
		const files = execFileSync('git', ['ls-files', 'src/**/*.ts', 'src/**/*.tsx'], { encoding: 'utf8' })
			.split('\n')
			.filter((file) => file && file !== ALLOWED)
		expect(files.length).toBeGreaterThan(100)
		const offenders = files.filter((file) =>
			/nextUrl\.(origin|host)\b|['"]x-forwarded-host['"]/.test(readFileSync(file, 'utf8'))
		)
		expect(offenders).toEqual([])
	})
})
