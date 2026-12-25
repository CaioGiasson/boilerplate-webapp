import { Prisma } from '@prisma/client'
import { RepositoryError } from '@/errors'
import { JOB_DEFAULT_MAX_ATTEMPTS, JOB_ERROR_MAX_LENGTH, JOB_STATUS, type JobStatus } from '@/constants/jobs'
import { periodicJobId } from '@/jobs/periodic'
import type { JobPayloads, JobType } from '@/jobs/types'

export type JobRecord = {
	id: string
	type: string
	payload: unknown
	status: string
	attempts: number
	maxAttempts: number
	runAt: Date
	lockedUntil: Date | null
	lockedBy: string | null
	lastError: string | null
	createdAt: Date
	finishedAt: Date | null
}

export type EnqueueOptions = {
	/** Agenda para depois; padrão: agora. */
	runAt?: Date
	maxAttempts?: number
}

/**
 * Fila sobre o Mongo. `claimNext` é atômico (`updateMany` condicional): dois workers nunca pegam o mesmo job.
 * Chame `enqueue` com o client da **transação do use case**: o job só passa a existir se a transação confirmar (outbox).
 */
export default class JobRepository {
	private prisma: Prisma.TransactionClient

	constructor(prisma: Prisma.TransactionClient) {
		this.prisma = prisma
	}

	async enqueue<T extends JobType>(type: T, payload: JobPayloads[T], options: EnqueueOptions = {}): Promise<string> {
		try {
			const job = await this.prisma.job.create({
				data: {
					type,
					payload: payload as unknown as Prisma.InputJsonValue,
					status: JOB_STATUS.PENDING,
					maxAttempts: options.maxAttempts ?? JOB_DEFAULT_MAX_ATTEMPTS,
					runAt: options.runAt ?? new Date(),
				},
				select: { id: true },
			})
			return job.id
		} catch (error: unknown) {
			throw new RepositoryError('Failed to enqueue job', error)
		}
	}

	/**
	 * Pega o próximo job elegível: `pending` com `runAt` vencido, **ou** `running` com a trava vencida (o worker
	 * que o tinha morreu). Marca `running`, trava por `lockSeconds` e conta a tentativa. `null` se não há nada.
	 */
	async claimNext(input: {
		now: Date
		lockSeconds: number
		workerId: string
		skipTypes?: string[]
	}): Promise<JobRecord | null> {
		try {
			const eligible: Prisma.JobWhereInput = {
				OR: [
					{ status: JOB_STATUS.PENDING, runAt: { lte: input.now } },
					{ status: JOB_STATUS.RUNNING, lockedUntil: { lt: input.now } },
				],
				...(input.skipTypes?.length ? { type: { notIn: input.skipTypes } } : {}),
			}
			const candidate = await this.prisma.job.findFirst({ where: eligible, orderBy: { runAt: 'asc' } })
			if (!candidate) return null

			const { count } = await this.prisma.job.updateMany({
				// Repete a condição: outro worker pode ter pego o candidato entre a leitura e a escrita.
				where: { id: candidate.id, ...eligible },
				data: {
					status: JOB_STATUS.RUNNING,
					lockedUntil: new Date(input.now.getTime() + input.lockSeconds * 1000),
					lockedBy: input.workerId,
					attempts: { increment: 1 },
				},
			})
			if (count !== 1) return null

			return await this.prisma.job.findFirst({ where: { id: candidate.id } })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to claim job', error)
		}
	}

	/** Prolonga a trava de um job em andamento. `false`: o job já é de outro worker. */
	async renewLock(id: string, input: { now: Date; lockSeconds: number; workerId: string }): Promise<boolean> {
		return this.updateOwned(id, input.workerId, 'Failed to renew job lock', {
			lockedUntil: new Date(input.now.getTime() + input.lockSeconds * 1000),
		})
	}

	/** Conclui e zera o payload (pode ter dado pessoal; o registro fica só para métrica até a retenção). */
	async markSucceeded(id: string, input: { now: Date; workerId: string }): Promise<boolean> {
		return this.updateOwned(id, input.workerId, 'Failed to mark job as succeeded', {
			status: JOB_STATUS.SUCCEEDED,
			payload: null,
			lockedUntil: null,
			lockedBy: null,
			lastError: null,
			finishedAt: input.now,
		})
	}

	/** Volta para `pending` com novo `runAt` (backoff). */
	async scheduleRetry(id: string, input: { runAt: Date; error: string; workerId: string }): Promise<boolean> {
		return this.updateOwned(id, input.workerId, 'Failed to schedule job retry', {
			status: JOB_STATUS.PENDING,
			runAt: input.runAt,
			lockedUntil: null,
			lockedBy: null,
			lastError: truncateError(input.error),
		})
	}

	/** Volta para `pending` sem contar a tentativa que acabou de começar. */
	async postpone(id: string, input: { runAt: Date; workerId: string }): Promise<boolean> {
		return this.updateOwned(id, input.workerId, 'Failed to postpone job', {
			status: JOB_STATUS.PENDING,
			runAt: input.runAt,
			lockedUntil: null,
			lockedBy: null,
			attempts: { decrement: 1 },
		})
	}

	/** Fim de uma execução de tarefa periódica: agenda a próxima, com as tentativas zeradas. */
	async scheduleNextRun(
		id: string,
		input: { runAt: Date; everySeconds: number; error?: string; workerId: string }
	): Promise<boolean> {
		return this.updateOwned(id, input.workerId, 'Failed to schedule next periodic run', {
			status: JOB_STATUS.PENDING,
			runAt: input.runAt,
			lockedUntil: null,
			lockedBy: null,
			attempts: 0,
			// Intervalo que gerou este `runAt`: durante um deploy, quem termina pode ser a versão com o intervalo antigo.
			payload: { everySeconds: input.everySeconds },
			lastError: input.error === undefined ? null : truncateError(input.error),
		})
	}

	/**
	 * Põe a tarefa periódica na fila, se ainda não está. Também a recoloca quando foi encerrada por uma versão que não a
	 * conhece e adianta a próxima execução quando o intervalo diminuiu.
	 */
	async ensurePeriodic(type: string, input: { everySeconds: number; now: Date }): Promise<void> {
		const { now } = input
		const id = periodicJobId(type)
		const payload = { everySeconds: input.everySeconds }
		try {
			const current = await this.prisma.job.findFirst({ where: { id } })
			if (!current) {
				await this.prisma.job.create({
					data: {
						id,
						type,
						payload,
						status: JOB_STATUS.PENDING,
						maxAttempts: JOB_DEFAULT_MAX_ATTEMPTS,
						runAt: now,
					},
				})
				return
			}

			const ended = current.status === JOB_STATUS.FAILED || current.status === JOB_STATUS.SUCCEEDED
			const previous = current.payload as typeof payload | null
			if (!ended && previous?.everySeconds === input.everySeconds) return

			const next = new Date(now.getTime() + input.everySeconds * 1000)
			await this.prisma.job.updateMany({
				// Repete o estado lido: outra instância pode ter pego a tarefa nesse meio-tempo.
				where: { id, status: current.status, runAt: current.runAt },
				data: {
					payload,
					...(current.status !== JOB_STATUS.RUNNING && { runAt: ended ? now : min(current.runAt, next) }),
					...(ended && { status: JOB_STATUS.PENDING, attempts: 0, finishedAt: null }),
				},
			})
		} catch (error: unknown) {
			// Outra instância criou a tarefa ao mesmo tempo.
			if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return
			throw new RepositoryError('Failed to ensure periodic job', error)
		}
	}

	/** Esgotou as tentativas (ou não tem como rodar): fica `failed` com o payload para diagnóstico. */
	async markFailed(id: string, input: { error: string; now: Date; workerId: string }): Promise<boolean> {
		return this.updateOwned(id, input.workerId, 'Failed to mark job as failed', {
			status: JOB_STATUS.FAILED,
			lockedUntil: null,
			lockedBy: null,
			lastError: truncateError(input.error),
			finishedAt: input.now,
		})
	}

	/** Só altera o job se ele ainda estiver com este worker: quem perdeu a trava não desfaz o trabalho de outro. */
	private async updateOwned(
		id: string,
		workerId: string,
		failure: string,
		data: Prisma.JobUpdateManyMutationInput
	): Promise<boolean> {
		try {
			const { count } = await this.prisma.job.updateMany({
				where: { id, status: JOB_STATUS.RUNNING, lockedBy: workerId },
				data,
			})
			return count === 1
		} catch (error: unknown) {
			throw new RepositoryError(failure, error)
		}
	}

	async countByStatus(): Promise<Record<JobStatus, number>> {
		try {
			const entries = await Promise.all(
				Object.values(JOB_STATUS).map(
					async (status) => [status, await this.prisma.job.count({ where: { status } })] as const
				)
			)
			return Object.fromEntries(entries) as Record<JobStatus, number>
		} catch (error: unknown) {
			throw new RepositoryError('Failed to count jobs', error)
		}
	}
}

function min(a: Date, b: Date): Date {
	return a < b ? a : b
}

export function truncateError(message: string): string {
	return message.length > JOB_ERROR_MAX_LENGTH ? `${message.slice(0, JOB_ERROR_MAX_LENGTH)}…` : message
}
