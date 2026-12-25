import { globSync } from 'node:fs'
import { join } from 'node:path'
import { getDependencies } from '@/container/dependencies'
import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'

describe('nome do use case no log', () => {
	it('todo use case está no container, e o log usa o nome do arquivo', () => {
		const useCases = Object.values(getDependencies()).filter((value) => value instanceof UseCaseMasterPort)
		const files = globSync('*.usecase.ts', { cwd: join(process.cwd(), 'src/useCases') })
		const expected = files.map((file) => file.charAt(0).toUpperCase() + file.slice(1).replace('.usecase.ts', ''))

		expect(useCases.map(({ logName }) => logName).sort()).toEqual(expected.sort())
	})
})
