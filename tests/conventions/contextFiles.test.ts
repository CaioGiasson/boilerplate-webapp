import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const GUIDE = 'docs/guidelines/CONTEXT_FILES.md'
const CONTEXT_MAX_BYTES = 20 * 1024
const AGENTS_MAX_BYTES = 16 * 1024
const LINE_MAX_CHARS = 800

/** Só para projeto que adotou a regra depois: arquivo e tamanho atual em bytes. Ele só pode diminuir. */
const OVERSIZED: Record<string, number> = {}

/** Citados nos arquivos, mas fora do Git. */
const GENERATED = ['prisma/schema.prisma']

const root = process.cwd()
const read = (file: string) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')
const list = (dir: string, suffix: string) =>
	(readdirSync(join(root, dir), { recursive: true }) as string[]).filter((file) => file.endsWith(suffix))

const contextFiles = readdirSync(root).filter((file) => /^CONTEXT.*\.md$/.test(file))
const everything = contextFiles.map(read).join('\n')

/** Itens das seções com esse título, em qualquer CONTEXT*.md: um módulo pode levar os dele para o próprio arquivo. */
const sectionLines = (title: string) =>
	everything
		.split(/^## /m)
		.filter((section) => section.startsWith(title))
		.flatMap((section) => section.split('\n').slice(1))
const withoutNotes = (line: string) => line.replace(/\([^)]*\)/g, '')
const codeNames = (text: string) => [...text.matchAll(/`(\w+)`/g)].map(([, name]) => name)

/** Compara o código com o que os arquivos dizem; cada divergência já vem com o que fazer. */
function inventoryProblems(inCode: string[], described: string[], where: string): string[] {
	return [
		...inCode.filter((name) => !described.includes(name)).map((name) => `${name}: acrescente em ${where}`),
		...described
			.filter((name) => !inCode.includes(name))
			.map((name) => `${name}: não existe mais, tire de ${where}`),
	]
}

describe.each([...contextFiles, 'AGENTS.md'])('%s', (file) => {
	const content = read(file)

	it('cabe no limite de tamanho', () => {
		const max = OVERSIZED[file] ?? (file === 'AGENTS.md' ? AGENTS_MAX_BYTES : CONTEXT_MAX_BYTES)
		const size = Buffer.byteLength(content)
		const problems =
			size > max
				? [
						`${size} de ${max} bytes: corte, mova para docs/ ou divida por assunto, sem aumentar o limite (${GUIDE})`,
					]
				: []
		expect(problems).toEqual([])
	})

	it('não tem linha longa demais', () => {
		const problems = content
			.split('\n')
			.map((line, index) => ({ number: index + 1, chars: line.length }))
			.filter(({ chars }) => chars > LINE_MAX_CHARS && !(file in OVERSIZED))
			.map(({ number, chars }) => `linha ${number} com ${chars} caracteres: quebre em lista (${GUIDE})`)
		expect(problems).toEqual([])
	})

	it('só cita caminhos que existem', () => {
		const links = [...content.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)].map(([, path]) => path)
		const inline = [...content.matchAll(/`([^`\n]+)`/g)]
			.map(([, text]) => text)
			.filter((text) =>
				/^(src|docs|scripts|tests|e2e|prisma|requests|public|deploy|tasks|\.cursor|\.github)\/[\w@./[\]-]+$/.test(
					text
				)
			)
		const problems = [...links, ...inline]
			.filter((path) => !/^(https?|mailto):/.test(path) && !GENERATED.includes(path))
			.filter((path) => !existsSync(join(root, path)))
			.map((path) => `${path}: não existe, corrija ou tire a citação`)
		expect(problems).toEqual([])
	})
})

it('todo CONTEXT*.md está no índice do CONTEXT.md', () => {
	const index = read('CONTEXT.md')
	const problems = contextFiles
		.filter((file) => !index.includes(`](${file})`))
		.map((file) => `${file}: acrescente uma linha com o link no índice do CONTEXT.md`)
	expect(problems).toEqual([])
})

describe('inventário igual ao código', () => {
	it('use cases', () => {
		const inCode = list('src/useCases', '.usecase.ts').map((file) => basename(file, '.usecase.ts'))
		const described = sectionLines('Use cases').flatMap((line) => codeNames(withoutNotes(line)))
		expect(inventoryProblems(inCode, described, '"## Use cases" (CONTEXT-CODE.md)')).toEqual([])
	})

	it('repositories e métodos', () => {
		const described = new Map(
			sectionLines('Repositories').flatMap((line) => {
				const name = /^- \*\*`(\w+)`\*\*/.exec(line)?.[1]
				return name ? [[name, codeNames(withoutNotes(line)).slice(1)] as const] : []
			})
		)
		const files = list('src/repositories', '.repository.ts')
		const names = files.map((file) => basename(file, '.repository.ts'))
		const methodProblems = files.flatMap((file, index) => {
			const body =
				read(join('src/repositories', file))
					.split(/^(?:export )?(?:default )?class /m)[1]
					?.split(/^}/m)[0] ?? ''
			const methods = [...body.matchAll(/^\t(?:async )?(\w+)[(<]/gm)]
				.map(([, method]) => method)
				.filter((method) => method !== 'constructor')
			const row = described.get(names[index])
			return row ? inventoryProblems(methods, row, `${names[index]} em "## Repositories"`) : []
		})
		expect([
			...inventoryProblems(names, [...described.keys()], '"## Repositories" (CONTEXT-CODE.md)'),
			...methodProblems,
		]).toEqual([])
	})

	it('services', () => {
		const missing = list('src/services', '.service.ts')
			.map((file) => basename(file, '.ts'))
			.filter((name) => !new RegExp(`[\`/]${name}\``).test(everything))
			.map((name) => `${name}: acrescente em "## Services" (CONTEXT-CODE.md)`)
		const gone = sectionLines('Services')
			.flatMap((line) => /^- \*\*`([\w./]+)`\*\*/.exec(line)?.[1] ?? [])
			.filter((path) => !existsSync(join(root, 'src/services', `${path}.ts`)))
			.map((path) => `${path}: não existe mais, tire de "## Services"`)
		expect([...missing, ...gone]).toEqual([])
	})

	it('models do Prisma', () => {
		const inCode = list('prisma/models', '.prisma').flatMap((file) =>
			[...read(join('prisma/models', file)).matchAll(/^model (\w+)/gm)].map(([, model]) => model)
		)
		const described = sectionLines('Coleções').flatMap((line) => /^\| `(\w+)`/.exec(line)?.[1] ?? [])
		expect(inventoryProblems(inCode, described, '"## Coleções" (CONTEXT-ENTITIES.md)')).toEqual([])
	})

	it('variáveis do .env.example (`PREFIXO_*` vale por um grupo)', () => {
		const exact = new Set([...everything.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map(([, name]) => name))
		const prefixes = [...everything.matchAll(/`([A-Z][A-Z0-9_]+_)\*`/g)].map(([, prefix]) => prefix)
		const problems = [...read('.env.example').matchAll(/^#?\s?([A-Z][A-Z0-9_]{3,})=/gm)]
			.map(([, name]) => name)
			.filter((name) => !exact.has(name) && !prefixes.some((prefix) => name.startsWith(prefix)))
			.map((name) => `${name}: acrescente em "## Variáveis de ambiente" (CONTEXT-ARCHITECTURE.md)`)
		expect(problems).toEqual([])
	})
})
