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
for (const file of files) collectFilterConstants(file, shared)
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
		['num objeto tipado como filtro', 'const a: Prisma.UserWhereInput = { deletedAt: null }'],
	])('acusa o caso errado: %s', (_case, source) => {
		expect(nullFilters(source)).toEqual(['1: deletedAt'])
	})

	it.each([
		['com o par no mesmo OR', 'f({ where: { OR: [{ readAt: null }, { readAt: { isSet: false } }] } })'],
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
