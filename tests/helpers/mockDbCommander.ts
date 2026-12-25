import * as Db from '@/managers/Db.manager'

/**
 * Mocks transactional and read paths for use case unit tests.
 * Call in beforeEach / per test with the fake prisma client.
 */
export function mockPrismaRuntime(client: unknown): void {
	// Toda abertura de sessão lê a flag do login restrito: por padrão, ausente.
	const prisma = { featureFlag: { findFirst: jest.fn().mockResolvedValue(null) }, ...(client as object) }
	const run = jest.fn(async (fn: (prismaClient: unknown, afterCommit: Db.AfterCommit) => Promise<unknown>) => {
		const effects: Array<() => Promise<unknown>> = []
		const result = await fn(prisma, (effect) => effects.push(effect))
		for (const effect of effects) await effect()
		return result
	})
	jest.spyOn(Db, 'runInTransaction').mockImplementation(run as typeof Db.runInTransaction)
	jest.spyOn(Db, 'runWithoutTransaction').mockImplementation(run as typeof Db.runWithoutTransaction)
}
