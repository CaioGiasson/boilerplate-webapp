import { ConcurrentWriteError, RepositoryError } from '@/errors'
import { getPrismaClient, isWriteConflictError, runInTransaction, runWithoutTransaction } from '@/managers/Db.manager'

jest.mock('@prisma/client', () => ({
	PrismaClient: jest.fn(() => ({
		$transaction: jest.fn(async (work: (tx: unknown) => Promise<unknown>) => work('tx')),
	})),
}))

/** Como o conflito chega na prática: o repository embrulha o erro do Prisma. */
const conflict = () => new RepositoryError('Failed to update user', Object.assign(new Error('x'), { code: 'P2034' }))

describe('runInTransaction', () => {
	const transaction = () => getPrismaClient().$transaction as jest.Mock
	beforeEach(() => transaction().mockClear())

	it('em conflito de escrita repete a transação, e só a que valeu gera efeito', async () => {
		const effects: string[] = []
		let attempt = 0

		const result = await runInTransaction(async (tx, afterCommit) => {
			attempt += 1
			const current = attempt
			afterCommit(async () => effects.push(`e-mail ${current}`))
			if (attempt < 3) throw conflict()
			return tx
		})

		expect(result).toBe('tx')
		expect(transaction()).toHaveBeenCalledTimes(3)
		expect(effects).toEqual(['e-mail 3'])
	})

	it('corrida pela chave única, avisada pelo repository, também repete', async () => {
		const work = jest.fn().mockRejectedValueOnce(new ConcurrentWriteError()).mockResolvedValue('ok')
		await expect(runInTransaction(work)).resolves.toBe('ok')
	})

	it('esgotadas as tentativas, responde 409 CONCURRENT_WRITE sem efeito nenhum', async () => {
		const effect = jest.fn()
		const running = runInTransaction(async (_tx, afterCommit) => {
			afterCommit(effect)
			throw conflict()
		})

		await expect(running).rejects.toMatchObject({ statusCode: 409, code: 'CONCURRENT_WRITE' })
		expect(transaction()).toHaveBeenCalledTimes(5)
		expect(effect).not.toHaveBeenCalled()
	})

	it('transação já cancelada pelo Mongo (P2028) também é conflito; tempo esgotado não é', () => {
		const p2028 = (message: string) =>
			new RepositoryError('x', Object.assign(new Error(message), { code: 'P2028' }))
		expect(isWriteConflictError(p2028('Transaction with { txnNumber: 3 } has been aborted.'))).toBe(true)
		expect(isWriteConflictError(p2028('Transaction already closed: the timeout was 5000 ms'))).toBe(false)
	})

	it('outro erro não é repetido', async () => {
		await expect(runInTransaction(async () => Promise.reject(new Error('regra')))).rejects.toThrow('regra')
		expect(transaction()).toHaveBeenCalledTimes(1)
	})

	it('o erro de um efeito chega a quem chamou', async () => {
		const running = runInTransaction(async (_tx, afterCommit) => {
			afterCommit(async () => Promise.reject(new Error('e-mail fora do ar')))
		})
		await expect(running).rejects.toThrow('e-mail fora do ar')
	})
})

describe('runWithoutTransaction', () => {
	it('responde 409 no conflito sem repetir, porque a função pode ter efeito externo', async () => {
		const work = jest.fn().mockRejectedValue(conflict())
		await expect(runWithoutTransaction(work)).rejects.toBeInstanceOf(ConcurrentWriteError)
		expect(work).toHaveBeenCalledTimes(1)
	})
})
