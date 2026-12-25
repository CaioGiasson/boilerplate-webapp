import * as Db from '@/managers/Db.manager'
import GetAccountDeletionStatus from '@/useCases/getAccountDeletionStatus.usecase'
import { accountDeletionDeadline } from '@/constants/accountDeletion'
import { NotFoundError, UnauthorizedError } from '@/errors'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'

const mockFindByIdIncludingDeleted = jest.fn()

jest.mock('@/repositories/User.repository', () =>
	jest.fn().mockImplementation(() => ({ findByIdIncludingDeleted: mockFindByIdIncludingDeleted }))
)

describe('GetAccountDeletionStatus', () => {
	beforeEach(() => {
		mockFindByIdIncludingDeleted.mockReset()
		mockPrismaRuntime({})
	})

	afterEach(() => {
		jest.restoreAllMocks()
	})

	it('devolve o prazo sem abrir transação', async () => {
		const inTransaction = jest.spyOn(Db, 'runInTransaction').mockRejectedValue(new Error('abriu transação'))
		const deletedAt = new Date()
		mockFindByIdIncludingDeleted.mockResolvedValue({ id: 'user-1', deletedAt })

		await expect(new GetAccountDeletionStatus().run({ userId: 'user-1' })).resolves.toEqual({
			deletedAt,
			deadlineAt: accountDeletionDeadline(deletedAt),
		})
		expect(inTransaction).not.toHaveBeenCalled()
	})

	it('404 para conta ativa', async () => {
		mockFindByIdIncludingDeleted.mockResolvedValue({ id: 'user-1', deletedAt: null })
		await expect(new GetAccountDeletionStatus().run({ userId: 'user-1' })).rejects.toBeInstanceOf(NotFoundError)
	})

	it('401 depois do prazo', async () => {
		mockFindByIdIncludingDeleted.mockResolvedValue({ id: 'user-1', deletedAt: new Date(0) })
		await expect(new GetAccountDeletionStatus().run({ userId: 'user-1' })).rejects.toBeInstanceOf(UnauthorizedError)
	})
})
