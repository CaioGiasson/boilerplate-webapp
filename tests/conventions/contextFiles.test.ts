import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

/** Regras em `docs/guidelines/CONTEXT_FILES.md`. O limite é para cortar, mover ou dividir, não para aumentar. */
const CONTEXT_MAX_BYTES = 20 * 1024
const AGENTS_MAX_BYTES = 16 * 1024
const LINE_MAX_CHARS = 800

/** Só para projeto que adotou a regra depois: arquivo e tamanho atual em bytes. Ele só pode diminuir. */
const OVERSIZED: Record<string, number> = {}

const root = process.cwd()
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const list = (dir: string, suffix: string) =>
	(readdirSync(join(root, dir), { recursive: true }) as string[]).filter((file) => file.endsWith(suffix))

const contextFiles = readdirSync(root).filter((file) => /^CONTEXT.*\.md$/.test(file))
const files = [...contextFiles, 'AGENTS.md']

describe.each(files)('%s', (file) => {
	const content = read(file)

	it('cabe no limite de tamanho', () => {
		const max = OVERSIZED[file] ?? (file === 'AGENTS.md' ? AGENTS_MAX_BYTES : CONTEXT_MAX_BYTES)
		expect(Buffer.byteLength(content)).toBeLessThanOrEqual(max)
	})

	it('não tem linha longa demais (vire lista)', () => {
		const long = content
			.split('\n')
			.map((line, index) => ({ line: index + 1, chars: line.length }))
			.filter(({ chars }) => chars > LINE_MAX_CHARS)
		expect(long).toEqual([])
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
		const paths = [...links, ...inline].filter((path) => !/^(https?|mailto):/.test(path))
		expect(paths.filter((path) => !existsSync(join(root, path)))).toEqual([])
	})
})

it('todo CONTEXT*.md está no índice do CONTEXT.md', () => {
	const index = read('CONTEXT.md')
	expect(contextFiles.filter((file) => !index.includes(`](${file})`))).toEqual([])
})

describe('CONTEXT-CODE.md', () => {
	const inventory = read('CONTEXT-CODE.md')
	const names = new Set([...inventory.matchAll(/`([^`\n]+)`/g)].map(([, name]) => name))

	it('lista todos os use cases', () => {
		const useCases = list('src/useCases', '.usecase.ts').map((file) => basename(file, '.usecase.ts'))
		expect(useCases.filter((name) => !names.has(name))).toEqual([])
	})

	it.each(list('src/repositories', '.repository.ts'))('%s: métodos iguais aos do código', (file) => {
		const name = basename(file, '.repository.ts')
		const row = inventory.split('\n').find((line) => line.startsWith(`- **\`${name}\`**`)) ?? ''
		const methods = [...read(join('src/repositories', file)).matchAll(/^\t(?:async )?(\w+)[(<]/gm)]
			.map(([, method]) => method)
			.filter((method) => method !== 'constructor')
		const listed = [...row.split('(+')[0].matchAll(/`(\w+)`/g)].map(([, method]) => method).slice(1)
		expect(listed.sort()).toEqual(methods.sort())
	})

	it('lista todos os services', () => {
		const services = list('src/services', '.service.ts').map((file) => basename(file, '.service.ts'))
		expect(services.filter((name) => !inventory.includes(name))).toEqual([])
	})
})

it('CONTEXT-ENTITIES.md descreve exatamente os models do Prisma', () => {
	const models = list('prisma/models', '.prisma').flatMap((file) =>
		[...read(join('prisma/models', file)).matchAll(/^model (\w+)/gm)].map(([, model]) => model)
	)
	const section = read('CONTEXT-ENTITIES.md').split('## Coleções')[1].split('\n## ')[0]
	const described = [...section.matchAll(/^\| `(\w+)`/gm)].map(([, model]) => model)
	expect(described.sort()).toEqual(models.sort())
})

it('CONTEXT-ARCHITECTURE.md cita toda variável do .env.example (`PREFIXO_*` vale por um grupo)', () => {
	const content = read('CONTEXT-ARCHITECTURE.md')
	const exact = new Set([...content.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map(([, name]) => name))
	const prefixes = [...content.matchAll(/`([A-Z][A-Z0-9_]+_)\*`/g)].map(([, prefix]) => prefix)
	const variables = [...read('.env.example').matchAll(/^#?\s?([A-Z][A-Z0-9_]{3,})=/gm)].map(([, name]) => name)
	expect(variables.filter((name) => !exact.has(name) && !prefixes.some((prefix) => name.startsWith(prefix)))).toEqual(
		[]
	)
})
