import { execFileSync } from 'node:child_process'

describe('fim de linha', () => {
	it('todo arquivo de texto versionado está em LF no Git', () => {
		const output = execFileSync('git', ['ls-files', '--eol'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
		const offenders = output.split('\n').filter((line) => /^i\/(crlf|mixed)\b/.test(line))
		expect(offenders).toEqual([])
	})

	it.each([
		['src/index.ts', 'lf'],
		['scripts/example.sh', 'lf'],
		['scripts/example.bat', 'crlf'],
	])('o .gitattributes define o checkout de %s como %s', (file, eol) => {
		const output = execFileSync('git', ['check-attr', 'eol', '--', file], { encoding: 'utf8' })
		expect(output.trim()).toBe(`${file}: eol: ${eol}`)
	})
})
