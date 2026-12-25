import { globSync } from 'node:fs'
import { join } from 'node:path'
import { getDependencies } from '@/container/dependencies'
import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'

describe('nome do use case no log', () => {
	it('todo use case está no container, com o nome da classe', () => {
		const useCases = Object.values(getDependencies()).filter((value) => value instanceof UseCaseMasterPort)

		// Aqui o Jest não encurta nomes: o da classe é o que o log de produção precisa mostrar.
		expect(useCases.filter(({ logName, constructor }) => logName !== constructor.name)).toEqual([])
		expect(useCases).toHaveLength(globSync('*.usecase.ts', { cwd: join(process.cwd(), 'src/useCases') }).length)
	})
})
