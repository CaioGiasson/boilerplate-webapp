import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import packageJson from '../../package.json'
import packageLock from '../../package-lock.json'

const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')
const headings = read('CHANGELOG.md')
	.split('\n')
	.filter((line) => line.startsWith('## '))
const releases = headings.slice(1)

function compareVersions(a: string, b: string): number {
	const [left, right] = [a, b].map((version) => version.split('.').map(Number))
	const index = left.findIndex((part, position) => part !== right[position])
	return index === -1 ? 0 : left[index] - right[index]
}

describe('versão e CHANGELOG.md', () => {
	it('começa pela seção Não lançado', () => {
		expect(headings[0]).toBe('## [Não lançado]')
	})

	it('cada versão tem número e data, da mais nova para a mais antiga', () => {
		expect(releases.length).toBeGreaterThan(0)
		for (const heading of releases) {
			expect(heading).toMatch(/^## \[\d+\.\d+\.\d+\] - \d{4}-\d{2}-\d{2}$/)
		}
		const versions = releases.map((heading) => heading.slice(4, heading.indexOf(']')))
		expect(versions).toEqual([...versions].sort((a, b) => compareVersions(b, a)))
		expect(new Set(versions).size).toBe(versions.length)
	})

	it('a versão do package.json é a última lançada no changelog', () => {
		expect(releases[0]).toContain(`[${packageJson.version}]`)
	})

	it('package-lock.json e CONTEXT.md trazem a mesma versão', () => {
		expect(packageLock.version).toBe(packageJson.version)
		expect(packageLock.packages[''].version).toBe(packageJson.version)
		expect(read('CONTEXT.md')).toMatch(
			new RegExp(`Versão do app.*\\*\\*${packageJson.version.replaceAll('.', '\\.')}\\*\\*`)
		)
	})
})
