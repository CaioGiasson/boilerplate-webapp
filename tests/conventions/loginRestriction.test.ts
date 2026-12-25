import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Quem troca a senha já está com uma sessão válida. */
const EXCEPTIONS = ['src/useCases/changeUserPassword.usecase.ts']

it('use case que abre sessão confere o login restrito', () => {
	const root = process.cwd()
	const openSession = globSync('src/useCases/**/*.ts', { cwd: root })
		.map((file) => ({ file: file.replaceAll('\\', '/'), source: readFileSync(join(root, file), 'utf8') }))
		.filter(({ source }) => source.includes('signSessionToken('))

	expect(openSession.length).toBeGreaterThan(EXCEPTIONS.length)
	expect(
		openSession.filter(({ source }) => !/\b(assertCanSignIn|canSignIn)\(/.test(source)).map(({ file }) => file)
	).toEqual(EXCEPTIONS)
})
