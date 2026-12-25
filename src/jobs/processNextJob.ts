import LogManager from '@/managers/Log.manager'
import type JobRepository from '@/repositories/Job.repository'
import type { JobRecord } from '@/repositories/Job.repository'
import {
	JOB_BACKOFF_BASE_SECONDS,
	JOB_BACKOFF_MAX_SECONDS,
	JOB_DEFAULT_LOCK_SECONDS,
	JOB_MAX_RUN_SECONDS,
} from '@/constants/jobs'
import type { JobHandler, JobType } from '@/jobs/types'

export type JobHandlers = Partial<{ [T in JobType]: JobHandler<T> }>

export type ProcessNextJobResult =
	| { processed: false }
	| { processed: true; jobId: string; type: string; outcome: 'succeeded' | 'retry' | 'failed' | 'lockLost' }

/**
 * Espera antes da tentativa seguinte: `30 s × 2^(tentativa-1)`, limitado a 1 h, com ±20 % de variação
 * (`random` em [0, 1)) para tentativas de jobs diferentes não baterem juntas no mesmo provedor.
 */
export function backoffSeconds(attempt: number, random: () => number = Math.random): number {
	const exponential = Math.min(JOB_BACKOFF_BASE_SECONDS * 2 ** Math.max(0, attempt - 1), JOB_BACKOFF_MAX_SECONDS)
	return Math.round(exponential * (0.8 + random() * 0.4))
}

function describeError(error: unknown): string {
	return error instanceof Error ? `${error.name}: ${error.message}` : String(error)
}

/** Renova a trava enquanto o handler roda. Devolve a função que para de renovar. */
function keepLock(job: JobRecord, renew: () => Promise<boolean>, lockSeconds: number): () => void {
	const startedAt = Date.now()
	let stopped = false
	const stop = () => {
		stopped = true
		clearInterval(timer)
	}
	const timer = setInterval(
		() => {
			if (Date.now() - startedAt >= JOB_MAX_RUN_SECONDS * 1000) {
				stop()
				LogManager.error('Job running for too long, lock released', { jobId: job.id, type: job.type })
				return
			}
			renew().then(
				(owned) => {
					// `stopped`: o job terminou com esta renovação em andamento, não perdeu a trava.
					if (owned || stopped) return
					stop()
					LogManager.warn('Job lock lost while running', { jobId: job.id, type: job.type })
				},
				(error: unknown) => LogManager.error('Job lock renewal failed', error)
			)
		},
		(lockSeconds * 1000) / 3
	)
	return stop
}

/**
 * Pega **um** job elegível e o executa. Semântica **at-least-once**: se o worker morrer depois do efeito e antes
 * de marcar `succeeded`, o job é retomado quando a trava vence e roda de novo — handler deve tolerar repetição.
 *
 * - A trava é renovada enquanto o handler roda, então o job pode durar mais que ela.
 * - Handler sem registro → `failed` na hora (sem retry: não há o que tentar).
 * - Erro do handler → `pending` com backoff, até `maxAttempts`; depois `failed` (payload preservado p/ diagnóstico).
 * - Job retomado além de `maxAttempts` (derrubou o processo todas as vezes) → `failed` sem rodar.
 * - Sucesso → `succeeded` e payload zerado.
 */
export async function processNextJob(input: {
	repository: JobRepository
	handlers: JobHandlers
	workerId: string
	now?: () => Date
	lockSeconds?: number
	random?: () => number
}): Promise<ProcessNextJobResult> {
	const { repository, workerId } = input
	const now = input.now ?? (() => new Date())
	const lockSeconds = input.lockSeconds ?? JOB_DEFAULT_LOCK_SECONDS
	const job: JobRecord | null = await repository.claimNext({ now: now(), lockSeconds, workerId })
	if (!job) return { processed: false }

	const finish = (outcome: 'succeeded' | 'retry' | 'failed', owned: boolean): ProcessNextJobResult => {
		if (!owned) LogManager.warn('Job result discarded: lock lost', { jobId: job.id, type: job.type, outcome })
		return { processed: true, jobId: job.id, type: job.type, outcome: owned ? outcome : 'lockLost' }
	}
	const fail = async (error: string) =>
		finish('failed', await repository.markFailed(job.id, { error, now: now(), workerId }))

	const handler = input.handlers[job.type as JobType] as JobHandler | undefined
	if (!handler) {
		LogManager.error('Job has no registered handler', { jobId: job.id, type: job.type })
		return fail(`No handler registered for "${job.type}"`)
	}
	if (job.attempts > job.maxAttempts) {
		LogManager.error('Job abandoned by the worker too many times', { jobId: job.id, type: job.type })
		return fail(`Worker stopped before finishing the job. Previous error: ${job.lastError ?? 'none'}`)
	}

	const stopRenewing = keepLock(
		job,
		async () => repository.renewLock(job.id, { now: now(), lockSeconds, workerId }),
		lockSeconds
	)
	try {
		await handler(job.payload as never, { jobId: job.id, attempt: job.attempts })
		return finish('succeeded', await repository.markSucceeded(job.id, { now: now(), workerId }))
	} catch (error: unknown) {
		const message = describeError(error)
		if (job.attempts >= job.maxAttempts) {
			LogManager.error('Job failed permanently', { jobId: job.id, type: job.type, attempts: job.attempts })
			return await fail(message)
		}

		const delay = backoffSeconds(job.attempts, input.random)
		LogManager.warn('Job failed, retry scheduled', {
			jobId: job.id,
			type: job.type,
			attempt: job.attempts,
			retryInSeconds: delay,
		})
		const runAt = new Date(now().getTime() + delay * 1000)
		return finish('retry', await repository.scheduleRetry(job.id, { runAt, error: message, workerId }))
	} finally {
		stopRenewing()
	}
}
