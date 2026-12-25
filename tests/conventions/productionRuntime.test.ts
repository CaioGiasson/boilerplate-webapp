import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import packageJson from '../../package.json'

const ROOT = join(__dirname, '../..')

function read(path: string): string {
	return readFileSync(join(ROOT, path), 'utf8')
}

/** Pacotes importados em runtime: ignora `import type` e caminhos relativos. */
function runtimePackages(source: string): string[] {
	const file = ts.createSourceFile('next.config.ts', source, ts.ScriptTarget.Latest)
	return file.statements
		.filter(ts.isImportDeclaration)
		.filter((node) => node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword)
		.map((node) => (node.moduleSpecifier as ts.StringLiteral).text)
		.filter((specifier) => !specifier.startsWith('.') && !specifier.startsWith('node:'))
		.map((specifier) =>
			specifier
				.split('/')
				.slice(0, specifier.startsWith('@') ? 2 : 1)
				.join('/')
		)
}

describe('o que roda na imagem de produção', () => {
	it('next.config.ts só importa pacotes de dependencies', () => {
		const packages = runtimePackages(read('next.config.ts'))
		expect(packages).toContain('next-intl')
		expect(packages.filter((name) => !(name in packageJson.dependencies))).toEqual([])
	})

	it.each(['.env.example', 'docker-compose.app.yaml'])(
		'a DATABASE_URL de %s limita o pool com a opção do MongoDB',
		(path) => {
			const urls = read(path)
				.split('\n')
				.filter((line) => /DATABASE_URL\W+mongodb/.test(line))
			expect(urls.length).toBeGreaterThan(0)
			for (const url of urls) {
				expect(url).toContain('maxPoolSize=')
				expect(url).not.toContain('connection_limit')
			}
		}
	)
})
