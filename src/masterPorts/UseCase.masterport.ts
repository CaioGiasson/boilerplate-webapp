import type { Prisma } from '@prisma/client'
import { runInTransaction, runWithoutTransaction, type AfterCommit } from '@/managers/Db.manager'
import LogManager from '@/managers/Log.manager'

export type Injectables = {
	prisma: Prisma.TransactionClient
	/** E-mail, push e qualquer efeito externo: a transação pode ser repetida, o efeito não. */
	afterCommit: AfterCommit
}

export default abstract class UseCaseMasterPort<Input, Output> {
	/** Nome no log. O container troca pelo nome da dependência, que o build não encurta. */
	logName = this.constructor.name

	/**
	 * When `false`, the use case runs against the root Prisma client without `$transaction`.
	 * Override on read-only use cases (list/get) and on those that call an external service around a single write.
	 * In a transaction `execute` may run more than once (write conflict): external effects go in `afterCommit`.
	 * Keep `true` for multi-write mutations (checked by `tests/conventions/useCaseTransactions.test.ts`).
	 */
	protected get transactional(): boolean {
		return true
	}

	protected abstract validate(input: Input): Promise<void>
	protected abstract execute(input: Input, injectables: Injectables): Promise<Output>

	async run(input: Input): Promise<Output> {
		LogManager.info(`Running use case ${this.logName}`)
		let output: Output

		try {
			await this.validate(input)
			if (this.transactional) {
				output = await runInTransaction(async (prisma, afterCommit) => {
					return this.execute(input, { prisma, afterCommit })
				})
			} else {
				output = await runWithoutTransaction(async (prisma, afterCommit) => {
					return this.execute(input, { prisma: prisma as Prisma.TransactionClient, afterCommit })
				})
			}
		} catch (error: unknown) {
			LogManager.error(`Error running use case ${this.logName}`, error)
			throw error
		} finally {
			LogManager.info(`Use case ${this.logName} completed`)
		}

		return output
	}
}
