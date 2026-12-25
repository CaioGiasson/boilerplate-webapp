import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { listRepositoryMethods, readUseCaseCalls } from '../helpers/useCaseRepositoryCalls'

const dir = join(process.cwd(), 'src', 'useCases')
const repositoryMethods = listRepositoryMethods()
const useCases = readdirSync(dir)
	.filter((name) => name.endsWith('.usecase.ts'))
	.map((name) => ({ name, ...readUseCaseCalls(join(dir, name), repositoryMethods) }))

describe('transação nos use cases', () => {
	it('a análise reconhece leituras, escritas e funções compartilhadas', () => {
		const find = (name: string) => useCases.find((item) => item.name === `${name}.usecase.ts`)

		expect(find('getUserProfile')).toMatchObject({ transactional: false, reads: ['findById'], writes: [] })
		// As escritas do login ficam em `useCases/shared/completeLogin.ts`.
		expect(find('loginUser')).toMatchObject({ transactional: true, writes: ['create', 'updateLastLoginDevice'] })
	})

	it('use case só de leitura não abre transação', () => {
		const offenders = useCases.filter((item) => item.transactional && item.writes.length === 0)
		expect(offenders.map((item) => item.name)).toEqual([])
	})

	it('use case com mais de uma escrita abre transação ou usa as fases do ADR-007', () => {
		const offenders = useCases.filter((item) => !item.transactional && !item.usesPhases && item.writes.length > 1)
		expect(offenders.map((item) => `${item.name}: ${item.writes.join(', ')}`)).toEqual([])
	})
})
