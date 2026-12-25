import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
	collectFilterConstants,
	findNullFilters,
	findRiskyGroupBy,
	parseSource,
	readOptionalFields,
	type FilterConstants,
} from '../helpers/findMongoFilterIssues'

const root = process.cwd()
const files = globSync(['src/**/*.{ts,tsx}', 'scripts/**/*.{mjs,cjs}', 'e2e/**/*.ts'], { cwd: root }).map((path) =>
	parseSource(path, readFileSync(join(root, path), 'utf8'))
)
const shared: FilterConstants = new Map()
// Entre arquivos, só constantes em MAIÚSCULAS: nomes comuns, como `where`, se repetem.
for (const file of files)
	for (const [name, value] of collectFilterConstants(file)) if (/^[A-Z_]+$/.test(name)) shared.set(name, value)
const models = globSync('prisma/models/*.prisma', { cwd: root }).map((path) => readFileSync(join(root, path), 'utf8'))
const optionalFields = readOptionalFields(models.join('\n'))

const nullFilters = (source: string) => findNullFilters(parseSource('example.ts', source))
const groupBys = (source: string) => findRiskyGroupBy(parseSource('example.ts', source), optionalFields)

describe('filtro null no MongoDB', () => {
	it.each([
		['direto', 'db.user.count({ where: { deletedAt: null } })'],
		['com equals', 'db.user.count({ where: { deletedAt: { equals: null } } })'],
		['dentro de AND', 'db.user.count({ where: { AND: [{ id }, { deletedAt: null }] } })'],
		[
			'num OR com o par de outro campo',
			'f({ where: { OR: [{ deletedAt: null }, { readAt: { isSet: false } }] } })',
		],
		['numa constante espalhada', 'const ACTIVE = { deletedAt: null }; f({ where: { id, ...ACTIVE } })'],
		['numa variável chamada where', 'const where = { deletedAt: null }; f({ where })'],
		['num ternário', 'const where = all ? {} : { deletedAt: null }; f({ where })'],
		['com ?? null', 'f({ where: { deletedAt: date ?? null } })'],
		['numa função que devolve filtro', 'function a(): Prisma.UserWhereInput { return { deletedAt: null } }'],
		['com satisfies', 'const a = { deletedAt: null } satisfies Prisma.UserWhereInput'],
		['num objeto tipado como filtro', 'const a: Prisma.UserWhereInput = { deletedAt: null }'],
	])('acusa o caso errado: %s', (_case, source) => {
		expect(nullFilters(source)).toEqual(['1: deletedAt'])
	})

	it.each([
		['com o par no mesmo OR', 'f({ where: { OR: [{ readAt: null }, { readAt: { isSet: false } }] } })'],
		[
			'com o OR numa constante',
			'const A = [{ readAt: null }, { readAt: { isSet: false } }]; f({ where: { OR: A } })',
		],
		[
			'com cada lado numa constante',
			'const A = { readAt: null }; const B = { readAt: { isSet: false } }; f({ where: { OR: [A, B] } })',
		],
		['negado', 'f({ where: { deletedAt: { not: null }, NOT: { readAt: null } } })'],
		['gravação', 'f({ where: { id }, data: { deletedAt: null } })'],
	])('aceita %s', (_case, source) => {
		expect(nullFilters(source)).toEqual([])
	})

	it('nenhum filtro do repositório deixa de fora o documento sem o campo', () => {
		expect(shared.has('NOT_DELETED_WHERE')).toBe(true)
		const offenders = files.flatMap((file) =>
			findNullFilters(file, collectFilterConstants(file, new Map(shared))).map(
				(issue) => `${file.fileName}:${issue}`
			)
		)
		expect(offenders).toEqual([])
	})
})

describe('groupBy no MongoDB', () => {
	it('acusa agrupamento por mais de um campo com campo opcional', () => {
		expect(groupBys("db.aiLog.groupBy({ by: ['query', 'vendor'] })")).toEqual(['1: aiLog.vendor'])
		expect(groupBys("db.aiLog.groupBy({ by: ['vendor'] })")).toEqual([])
		expect(groupBys("db.aiLog.groupBy({ by: ['query', 'model'] })")).toEqual([])
	})

	it('nenhum groupBy do repositório corre esse risco', () => {
		expect(files.flatMap((file) => findRiskyGroupBy(file, optionalFields))).toEqual([])
	})
})
