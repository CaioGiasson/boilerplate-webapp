import type { PrismaClient } from '@prisma/client'
import { getPrismaClient, runInTransaction } from '@/managers/Db.manager'
import type { Injectables } from '@/masterPorts/UseCase.masterport'

export type RootPrismaClient = PrismaClient

/**
 * Root Prisma client for storage phases (ADR-007). Spaces/File side effects are not
 * rolled back with Mongo `$transaction` — use only in phase A/C helpers below.
 */
export function getRootPrismaClient(): RootPrismaClient {
	return getPrismaClient()
}

/**
 * Phase A — storage upload on root (File + Spaces).
 * Phase B — domain write in Mongo transaction (`injectables.prisma`).
 * Phase C — compensate storage if B fails (e.g. orphan object).
 */
export async function runStorageUploadThenTransaction<TStorage, TResult>(params: {
	storageUpload: (root: RootPrismaClient) => Promise<TStorage>
	transactionPhase: (injectables: Injectables, storage: TStorage) => Promise<TResult>
	compensateStorage: (root: RootPrismaClient, storage: TStorage) => Promise<void>
	afterTransaction?: (root: RootPrismaClient, storage: TStorage, result: TResult) => Promise<void>
}): Promise<TResult> {
	const root = getRootPrismaClient()
	const storage = await params.storageUpload(root)
	let committed = false
	try {
		const result = await runInTransaction((prisma, afterCommit) => {
			afterCommit(async () => {
				committed = true
			})
			return params.transactionPhase({ prisma, afterCommit }, storage)
		})
		if (params.afterTransaction) {
			await params.afterTransaction(root, storage, result)
		}
		return result
	} catch (error) {
		// Depois do commit o arquivo já está em uso: falha de efeito não pode marcá-lo como órfão.
		if (!committed) await params.compensateStorage(root, storage)
		throw error
	}
}

/**
 * Phase A — external call that must happen only once (e.g. exchanging a single-use OAuth code).
 * Phase B — Mongo transaction, which may be repeated on a write conflict.
 */
export async function runExternalCallThenTransaction<TExternal, TResult>(params: {
	externalCall: () => Promise<TExternal>
	transactionPhase: (injectables: Injectables, external: TExternal) => Promise<TResult>
}): Promise<TResult> {
	const external = await params.externalCall()
	return runInTransaction((prisma, afterCommit) => params.transactionPhase({ prisma, afterCommit }, external))
}

/**
 * Phase B — Mongo transaction first.
 * Phase A — storage work on root after commit (safe when TX must precede Spaces), e.g. cleanup or an optional photo
 * for a row that the transaction creates.
 */
export async function runTransactionThenStorage<TResult, TFinal>(params: {
	transactionPhase: (injectables: Injectables) => Promise<TResult>
	storagePhase: (root: RootPrismaClient, result: TResult) => Promise<TFinal>
}): Promise<TFinal> {
	const result = await runInTransaction((prisma, afterCommit) => params.transactionPhase({ prisma, afterCommit }))
	return params.storagePhase(getRootPrismaClient(), result)
}
