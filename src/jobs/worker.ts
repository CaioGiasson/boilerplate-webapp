import { randomUUID } from 'node:crypto'
import { runWithoutTransaction } from '@/managers/Db.manager'
import LogManager from '@/managers/Log.manager'
import JobRepository from '@/repositories/Job.repository'
import { JOB_DEFAULT_POLL_INTERVAL_MS, JOB_DEFAULT_TYPE_LIMIT, JOB_PERIODIC_CHECK_MS } from '@/constants/jobs'
import type { EnvVars } from '@/config/env'
import type { PeriodicJobs } from '@/jobs/periodic'
import { buildJobHandlers, buildPeriodicJobs, JOB_LIMITS } from '@/jobs/registry'
import { processNextJob, type JobHandlers } from '@/jobs/processNextJob'

export type JobWorker = {
	/** Para de pegar jobs novos e espera os que estão rodando terminarem. */
	stop(): Promise<void>
}

/** Intervalo entre consultas quando a fila está vazia (`JOBS_POLL_INTERVAL_MS`, mínimo 500 ms). */
export function resolvePollIntervalMs(env: EnvVars = process.env): number {
	const parsed = Number(env.JOBS_POLL_INTERVAL_MS)
	return Number.isInteger(parsed) && parsed >= 500 ? parsed : JOB_DEFAULT_POLL_INTERVAL_MS
}

/** O worker liga por padrão; `JOBS_WORKER=off` desliga (ex.: réplica que só atende HTTP). Nunca roda nos testes. */
export function isJobWorkerEnabled(env: EnvVars = process.env): boolean {
	if (env.NODE_ENV === 'test') return false
	return env.JOBS_WORKER?.trim().toLowerCase() !== 'off'
}

/** Intervalo inválido (ex.: vindo de uma variável vazia) desliga só aquela tarefa. */
function withValidInterval(periodicJobs: PeriodicJobs): PeriodicJobs {
	return Object.fromEntries(
		Object.entries(periodicJobs).filter(([name, { everySeconds }]) => {
			const valid = Number.isFinite(everySeconds) && everySeconds >= 1
			if (!valid) LogManager.error('Periodic job ignored: invalid interval', { name, everySeconds })
			return valid
		})
	)
}

/**
 * Laço do worker dentro do próprio processo web. Roda ao mesmo tempo até o limite de cada tipo (`limits`; 1 para os
 * demais), então um job demorado não segura os de outro tipo. Consulta a fila a cada `intervalMs` e quando um job
 * termina. Usa `runWithoutTransaction` (mesmo acesso do `UseCaseMasterPort`) e **não** é um use case para não gerar uma
 * linha de log por consulta. O consumo é atômico, então mais de um worker (ou réplica) não duplica job.
 */
export function startJobWorker(
	options: {
		handlers?: JobHandlers
		periodicJobs?: PeriodicJobs
		limits?: Record<string, number>
		intervalMs?: number
		workerId?: string
	} = {}
): JobWorker {
	const handlers = options.handlers ?? buildJobHandlers()
	const periodicJobs = withValidInterval(options.periodicJobs ?? buildPeriodicJobs())
	const limits: Record<string, number> = options.limits ?? JOB_LIMITS
	const intervalMs = options.intervalMs ?? resolvePollIntervalMs()
	const workerId = options.workerId ?? `${process.pid}-${randomUUID().slice(0, 8)}`

	const running = new Set<Promise<void>>()
	const runningByType = new Map<string, number>()
	let stopped = false
	let timer: NodeJS.Timeout | undefined
	let filling: Promise<void> | undefined
	let fillAgain = false
	let periodicCheckedAt = -Infinity

	const count = (type: string, delta: number) => runningByType.set(type, (runningByType.get(type) ?? 0) + delta)

	/** Pega um job e o deixa rodando. Resolve assim que ele começa: `false` se não havia nenhum. */
	const startNext = () =>
		new Promise<boolean>((resolve, reject) => {
			let type: string | undefined
			const job = runWithoutTransaction((prisma) =>
				processNextJob({
					repository: new JobRepository(prisma),
					handlers,
					periodicJobs,
					// Uma identidade por execução: se a trava vencer e outra vaga daqui retomar o job, o resultado da
					// primeira é descartado, como entre instâncias.
					workerId: `${workerId}-${randomUUID().slice(0, 8)}`,
					skipTypes: [...runningByType]
						.filter(([name, total]) => total >= (limits[name] ?? JOB_DEFAULT_TYPE_LIMIT))
						.map(([name]) => name),
					onClaimed: (claimed) => {
						type = claimed.type
						count(type, 1)
						resolve(true)
					},
				})
			)
				.then(
					() => resolve(false),
					(error: unknown) => {
						// Sem job pego, quem trata é o laço; com job, a trava vence e ele é retomado.
						if (type === undefined) reject(error)
						else LogManager.error('Job result could not be saved', { type, error })
					}
				)
				.finally(() => {
					running.delete(job)
					if (type === undefined) return
					count(type, -1)
					void fill()
				})
			running.add(job)
		})

	const ensurePeriodicJobs = async () => {
		if (Date.now() - periodicCheckedAt < JOB_PERIODIC_CHECK_MS) return
		await runWithoutTransaction(async (prisma) => {
			const repository = new JobRepository(prisma)
			for (const [name, { everySeconds }] of Object.entries(periodicJobs)) {
				try {
					await repository.ensurePeriodic(name, { everySeconds, now: new Date() })
				} catch (error: unknown) {
					LogManager.error('Failed to schedule periodic job', { name, error })
				}
			}
		})
		periodicCheckedAt = Date.now()
	}

	/** Pega jobs até a fila ou os limites acabarem. Uma chamada durante outra só pede mais uma volta. */
	const fill = async (): Promise<void> => {
		if (stopped) return
		fillAgain = true
		filling ??= (async () => {
			try {
				await ensurePeriodicJobs()
				while (fillAgain && !stopped) {
					fillAgain = false
					while (!stopped && (await startNext()));
				}
			} catch (error: unknown) {
				// Banco fora do ar etc.: espera o próximo intervalo em vez de girar em falso.
				LogManager.error('Job worker tick failed', error)
			} finally {
				filling = undefined
			}
		})()
		return filling
	}

	const schedule = () => {
		if (stopped) return
		timer = setTimeout(() => void fill().finally(schedule), intervalMs)
		timer.unref()
	}

	LogManager.info('Job worker started', { workerId, intervalMs })
	schedule()

	return {
		async stop() {
			stopped = true
			if (timer) clearTimeout(timer)
			await filling
			await Promise.all(running)
		},
	}
}
