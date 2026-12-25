import * as Db from '@/managers/Db.manager'
import RecoverOrGenerateExample from '@/useCases/recoverOrGenerateExample.usecase'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'
import ExampleService from '@/services/Example/Example.service'
import { ValidationError } from '@/errors'

const mockRecoverFromCache = jest.fn()
const mockCreate = jest.fn()

jest.mock('@/repositories/Example.repository', () =>
	jest.fn().mockImplementation(() => ({ recoverFromCache: mockRecoverFromCache, create: mockCreate }))
)

describe('RecoverOrGenerateExample', () => {
	const exampleService = {
		generate: jest.fn(),
	} as unknown as ExampleService

	beforeEach(() => {
		jest.clearAllMocks()
		mockPrismaRuntime({})
	})

	afterAll(() => {
		jest.restoreAllMocks()
	})

	it('deve rejeitar identifier vazio', async () => {
		const useCase = new RecoverOrGenerateExample(exampleService)

		await expect(useCase.run({ identifier: '' })).rejects.toBeInstanceOf(ValidationError)
	})

	it('chama o serviço externo e grava sem abrir transação', async () => {
		const inTransaction = jest.spyOn(Db, 'runInTransaction').mockRejectedValue(new Error('abriu transação'))
		mockRecoverFromCache.mockResolvedValue(null)
		mockCreate.mockResolvedValue({ identifier: '0', random: '42' })
		jest.mocked(exampleService.generate).mockResolvedValue({
			id: 'x',
			value: '42',
			created_at: new Date(0).toISOString(),
		})

		await expect(new RecoverOrGenerateExample(exampleService).run({ identifier: 'a' })).resolves.toEqual({
			identifier: '0',
			random: '42',
		})
		expect(mockCreate).toHaveBeenCalledWith('0', '42')
		expect(inTransaction).not.toHaveBeenCalled()
	})

	it('devolve o valor guardado sem chamar o serviço externo', async () => {
		mockRecoverFromCache.mockResolvedValue({ identifier: 'a', random: '7' })

		await expect(new RecoverOrGenerateExample(exampleService).run({ identifier: 'a' })).resolves.toEqual({
			identifier: 'a',
			random: '7',
		})
		expect(exampleService.generate).not.toHaveBeenCalled()
	})
})
