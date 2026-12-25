import { execFileSync } from 'node:child_process'

function listLineEndings(): string[] {
	return execFileSync('git', ['ls-files', '--eol'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\n')
}

describe('fim de linha', () => {
	it('todo arquivo de texto versionado está em LF no Git', () => {
		expect(listLineEndings().filter((line) => /^i\/(crlf|mixed)\b/.test(line))).toEqual([])
	})

	// O Docker Compose monta scripts direto do disco, onde o CRLF sobrevive mesmo com o Git em LF.
	it('os scripts .sh estão em LF também no disco', () => {
		expect(listLineEndings().filter((line) => /\sw\/(crlf|mixed)\s.*\.sh$/.test(line))).toEqual([])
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
