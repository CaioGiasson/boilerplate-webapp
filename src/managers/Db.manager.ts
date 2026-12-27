import { Prisma, PrismaClient } from '@prisma/client'
import { ConcurrentWriteError } from '@/errors'
import LogManager from '@/managers/Log.manager'
import { retryWithJitter } from '@/utils/retryWithJitter'

const globalForPrisma = globalThis as unknown as {
	prismaClient: PrismaClient | undefined
}

/**
 * Process-wide Prisma client (DI-03). Do not create PrismaClient per request.
 */
export function getPrismaClient(): PrismaClient {
	if (!globalForPrisma.prismaClient) {
		globalForPrisma.prismaClient = new PrismaClient()
	}

	return globalForPrisma.prismaClient
}

let pingInProgress: Promise<void> | null = null

/** Falha se o banco não responde no prazo. Chamadas simultâneas dividem uma consulta só: a rota que a usa é pública. */
export async function pingDatabase(timeoutMs: number): Promise<void> {
	pingInProgress ??= Promise.resolve(getPrismaClient().$runCommandRaw({ ping: 1 }))
		.then(() => undefined)
		.finally(() => {
			pingInProgress = null
		})
	let timer: NodeJS.Timeout | undefined
	const timeout = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => reject(new Error('Database ping timed out')), timeoutMs)
	})
	try {
		await Promise.race([pingInProgress, timeout])
	} finally {
		clearTimeout(timer)
	}
}

type Effect = () => Promise<unknown>

/**
 * Agenda um efeito externo (e-mail, push…) para depois do commit. O erro de um efeito chega a quem chamou, com os
 * dados já gravados: trate-o dentro do efeito quando ele for "melhor esforço".
 */
export type AfterCommit = (effect: Effect) => void

/**
 * Conflito de escrita ou deadlock do Mongo, inclusive embrulhado em `RepositoryError`. Costuma vir como P2034; quando
 * só aparece no commit, ou no comando seguinte ao que falhou, vem como P2028 "has been aborted". Os outros P2028
 * (tempo esgotado, espera por conexão) não são conflito.
 */
export function isWriteConflictError(error: unknown): boolean {
	for (let current = error; typeof current === 'object' && current !== null;) {
		const { code, message, cause } = current as { code?: unknown; message?: unknown; cause?: unknown }
		if (code === 'P2034') return true
		if (code === 'P2028' && /has been aborted/i.test(String(message))) return true
		current = cause
	}
	return false
}

/** `ConcurrentWriteError` vem do repository que perdeu a corrida pela chave única: repetir encontra o registro do outro. */
const shouldRetry = (error: unknown) => error instanceof ConcurrentWriteError || isWriteConflictError(error)

const CONFLICT_RETRY = { maxAttempts: 5, baseDelayMs: 20, maxDelayMs: 250, shouldRetry }

async function rejectConflictAs409<T>(work: () => Promise<T>): Promise<T> {
	try {
		return await work()
	} catch (error: unknown) {
		if (isWriteConflictError(error)) {
			LogManager.warn('Write conflict not resolved', error)
			throw new ConcurrentWriteError()
		}
		throw error
	}
}

/**
 * Multi-write mutations — Mongo `$transaction`. Em conflito de escrita, `func` roda **de novo** do início: efeito
 * externo dentro dela se repetiria, então passe-o para `afterCommit`. Esgotadas as tentativas, 409 `CONCURRENT_WRITE`.
 */
export async function runInTransaction<T>(
	func: (tx: Prisma.TransactionClient, afterCommit: AfterCommit) => Promise<T>
): Promise<T> {
	const effects: Effect[] = []
	const attempt = async () => {
		effects.length = 0
		return getPrismaClient().$transaction(async (prisma: Prisma.TransactionClient) =>
			func(prisma, (effect) => effects.push(effect))
		)
	}
	const result = await rejectConflictAs409(() => retryWithJitter(attempt, CONFLICT_RETRY))
	for (const effect of effects) await effect()
	return result
}

/**
 * Path without a Prisma transaction: read-only use cases, or a single write around an external call. Não repete em
 * caso de conflito, porque `func` pode ter efeito externo.
 */
export async function runWithoutTransaction<T>(
	func: (client: PrismaClient, afterCommit: AfterCommit) => Promise<T>
): Promise<T> {
	const effects: Effect[] = []
	const result = await rejectConflictAs409(() => func(getPrismaClient(), (effect) => effects.push(effect)))
	for (const effect of effects) await effect()
	return result
}
