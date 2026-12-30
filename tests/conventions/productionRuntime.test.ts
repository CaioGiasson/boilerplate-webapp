import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { resolveShutdownTimeoutMs } from '@/lib/gracefulShutdown'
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

	it.each(['.env.example', 'docker-compose.app.yaml', 'deploy/vm/compose.yaml'])(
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

describe('desligamento na produção', () => {
	// Sem a variável, o Next trata o SIGTERM sozinho e sai sem esperar o job em andamento.
	it('a imagem e o npm start deixam o SIGTERM com o app', () => {
		expect(read('Dockerfile')).toContain('NEXT_MANUAL_SIG_HANDLE=1')
		expect(read('scripts/next-port.mjs')).toContain('NEXT_MANUAL_SIG_HANDLE')
	})

	it.each(['docker-compose.app.yaml', 'deploy/vm/compose.yaml'])('%s espera mais que o limite do app', (path) => {
		const seconds = Number(read(path).match(/stop_grace_period: (\d+)s/)?.[1])
		expect(seconds * 1000).toBeGreaterThan(resolveShutdownTimeoutMs({ NODE_ENV: 'production' }))
	})
})

describe('conexões ociosas na produção', () => {
	// O nginx as guarda por 60 s. Se o app fechar antes, um envio que caia numa delas dá 502.
	it.each([
		['Dockerfile', /"--keepAliveTimeout", "(\d+)"/],
		['scripts/next-port.mjs', /'--keepAliveTimeout', '(\d+)'/],
	])('%s as mantém por mais tempo que o nginx', (path, option) => {
		expect(Number(read(path).match(option)?.[1])).toBeGreaterThan(60_000)
	})
})

describe('nomes no compose', () => {
	it.each(['docker-compose.yaml', 'docker-compose.app.yaml', 'deploy/vm/compose.yaml'])(
		'%s não fixa o que colide entre projetos',
		(path) => {
			const compose = read(path)
			expect(compose).not.toMatch(/^\s*container_name:/m)
			expect(compose).not.toMatch(/127\.0\.0\.1:\d+:/)
		}
	)
})

describe('senha do Mongo na linha de comando', () => {
	// `-p "$SENHA"` quebra quando a senha gerada (base64url) começa com hífen: o mongosh a lê como opção.
	it.each(['docker-compose.yaml', 'deploy/vm/compose.yaml'])('%s passa a senha colada na opção', (path) => {
		const compose = read(path)
		expect(compose).toContain('--password="$$MONGO_INITDB_ROOT_PASSWORD"')
		expect(compose).not.toMatch(/\s-p\s+"\$\$/)
	})

	it('o deploy da VM também', () => {
		const script = read('deploy/vm/database.sh')
		expect(script).toContain('--password="$MONGO_INITDB_ROOT_PASSWORD"')
		expect(script).not.toMatch(/(--password|\s-p)\s+"\$/)
	})
})
