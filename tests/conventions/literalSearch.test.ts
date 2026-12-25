import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** No MongoDB, estes filtros do Prisma viram regex: sem `escapeRegex`, `.*` casa com tudo. */
const UNESCAPED = /\b(contains|startsWith|endsWith):(?!\s*(escapeRegex\(|'))/

describe('busca por texto nos repositories', () => {
	it('escapa o texto digitado', () => {
		const root = join(process.cwd(), 'src', 'repositories')
		const found = readdirSync(root).filter((name) => UNESCAPED.test(readFileSync(join(root, name), 'utf8')))
		expect(found).toEqual([])
	})

	it('a análise reconhece os dois casos', () => {
		expect(UNESCAPED.test('{ contains: input.q }')).toBe(true)
		expect(UNESCAPED.test('{ contains: escapeRegex(input.q) }')).toBe(false)
	})
})
