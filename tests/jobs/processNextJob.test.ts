import { backoffSeconds, processNextJob, type JobHandlers } from '@/jobs/processNextJob'
import { periodicJobId } from '@/jobs/periodic'
import { PostponeJob } from '@/jobs/postponeJob'
import { JOB_MAX_RUN_SECONDS } from '@/constants/jobs'
import LogManager from '@/managers/Log.manager'
import type JobRepository from '@/repositories/Job.repository'
import type { JobRecord } from '@/repositories/Job.repository'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const NOW = new Date('2026-10-26T12:00:00.000Z')

function job(overrides: Partial<JobRecord> = {}): JobRecord {
	return {
		id: 'job-1',
		type: 'email.send',
		payload: { to: 'ada@example.com', subject: 'Oi', text: 'Olá' },
		status: 'running',
		attempts: 1,
		maxAttempts: 5,
		runAt: NOW,
		lockedUntil: new Date(NOW.getTime() + 300_000),
		lockedBy: 'worker-1',
		lastError: null,
		createdAt: NOW,
		finishedAt: null,
		...overrides,
	}
}

function fakeRepository(claimed: JobRecord | null) {
	return {
		claimNext: jest.fn(async () => claimed),
		renewLock: jest.fn(async () => true),
		markSucceeded: jest.fn(async () => true),
		scheduleRetry: jest.fn(async () => true),
		markFailed: jest.fn(async () => true),
		postpone: jest.fn(async () => true),
		scheduleNextRun: jest.fn(async () => true),
	}
}

async function run(
	repository: ReturnType<typeof fakeRepository>,
	handlers: JobHandlers,
	extra: Partial<Parameters<typeof processNextJob>[0]> = {}
) {
	return processNextJob({
		repository: repository as unknown as JobRepository,
		handlers,
		workerId: 'worker-1',
		now: () => NOW,
		lockSeconds: 120,
		...extra,
	})
}

describe('backoffSeconds', () => {
	const middle = () => 0.5 // fator 1.0

	it('dobra a cada tentativa e limita a 1 hora', () => {
		expect([1, 2, 3, 4, 5].map((attempt) => backoffSeconds(attempt, middle))).toEqual([30, 60, 120, 240, 480])
		expect(backoffSeconds(10, middle)).toBe(3600)
		expect(backoffSeconds(50, middle)).toBe(3600)
	})

	it('varia ±20 % para as tentativas não sincronizarem', () => {
		expect(backoffSeconds(3, () => 0)).toBe(96)
		expect(backoffSeconds(3, () => 0.999)).toBe(144)
	})

	it('tentativa 0 ou negativa não quebra', () => {
		expect(backoffSeconds(0, middle)).toBe(30)
		expect(backoffSeconds(-3, middle)).toBe(30)
	})
})

describe('processNextJob', () => {
	it('fila vazia: não faz nada', async () => {
		const repository = fakeRepository(null)
		const handler = jest.fn()

		await expect(run(repository, { 'email.send': handler })).resolves.toEqual({ processed: false })

		expect(handler).not.toHaveBeenCalled()
		expect(repository.claimNext).toHaveBeenCalledWith({ now: NOW, lockSeconds: 120, workerId: 'worker-1' })
	})

	it('sucesso: roda o handler com payload e tentativa e marca concluído', async () => {
		const repository = fakeRepository(job({ attempts: 2 }))
		const handler = jest.fn(async () => undefined)

		const result = await run(repository, { 'email.send': handler })

		expect(handler).toHaveBeenCalledWith(
			{ to: 'ada@example.com', subject: 'Oi', text: 'Olá' },
			{ jobId: 'job-1', attempt: 2 }
		)
		expect(repository.markSucceeded).toHaveBeenCalledWith('job-1', { now: NOW, workerId: 'worker-1' })
		expect(result).toEqual({ processed: true, jobId: 'job-1', type: 'email.send', outcome: 'succeeded' })
		expect(repository.scheduleRetry).not.toHaveBeenCalled()
	})

	it('erro com tentativas sobrando: reagenda com backoff e guarda o erro', async () => {
		const repository = fakeRepository(job({ attempts: 2 }))

		const result = await run(
			repository,
			{ 'email.send': async () => Promise.reject(new Error('provedor fora do ar')) },
			{ random: () => 0.5 }
		)

		expect(repository.scheduleRetry).toHaveBeenCalledWith('job-1', {
			runAt: new Date(NOW.getTime() + 60_000),
			error: 'Error: provedor fora do ar',
			workerId: 'worker-1',
		})
		expect(result).toMatchObject({ outcome: 'retry' })
		expect(repository.markFailed).not.toHaveBeenCalled()
		expect(repository.markSucceeded).not.toHaveBeenCalled()
	})

	it('esgotou as tentativas: marca falho (sem reagendar)', async () => {
		const repository = fakeRepository(job({ attempts: 5, maxAttempts: 5 }))

		const result = await run(repository, { 'email.send': async () => Promise.reject('texto solto') })

		expect(repository.markFailed).toHaveBeenCalledWith('job-1', {
			error: 'texto solto',
			now: NOW,
			workerId: 'worker-1',
		})
		expect(repository.scheduleRetry).not.toHaveBeenCalled()
		expect(result).toMatchObject({ outcome: 'failed' })
	})

	it('tipo sem handler registrado: falha na hora, sem retry', async () => {
		const repository = fakeRepository(job({ type: 'tipo.desconhecido' }))

		const result = await run(repository, {})

		expect(repository.markFailed).toHaveBeenCalledWith('job-1', {
			error: 'No handler registered for "tipo.desconhecido"',
			now: NOW,
			workerId: 'worker-1',
		})
		expect(repository.scheduleRetry).not.toHaveBeenCalled()
		expect(result).toMatchObject({ processed: true, outcome: 'failed' })
	})

	it('o último erro de handler que lança antes de qualquer await também é tratado', async () => {
		const repository = fakeRepository(job())

		await run(repository, {
			'email.send': () => {
				throw new Error('síncrono')
			},
		})

		expect(repository.scheduleRetry).toHaveBeenCalledTimes(1)
	})

	it('job retomado além do limite de tentativas não roda de novo', async () => {
		const repository = fakeRepository(job({ attempts: 6, maxAttempts: 5 }))
		const handler = jest.fn()

		await expect(run(repository, { 'email.send': handler })).resolves.toMatchObject({ outcome: 'failed' })
		expect(handler).not.toHaveBeenCalled()
	})
})

describe('adiar', () => {
	it('volta para a fila no prazo pedido, sem contar como falha nem na última tentativa', async () => {
		const repository = fakeRepository(job({ attempts: 5, maxAttempts: 5 }))

		const result = await run(repository, {
			'email.send': async () => {
				throw new PostponeJob(90, 'limite do provedor')
			},
		})

		expect(result).toMatchObject({ outcome: 'postponed' })
		expect(repository.postpone).toHaveBeenCalledWith('job-1', {
			runAt: new Date(NOW.getTime() + 90_000),
			workerId: 'worker-1',
		})
		expect(repository.scheduleRetry).not.toHaveBeenCalled()
		expect(repository.markFailed).not.toHaveBeenCalled()
	})
})

it.each([0, -5, NaN])('adiar por %p segundos espera 30 s em vez de girar sem pausa', (seconds) => {
	expect(new PostponeJob(seconds, 'x').delaySeconds).toBe(30)
})

describe('tarefa periódica', () => {
	const id = periodicJobId('cache.refresh')
	const claimed = (overrides: Partial<JobRecord> = {}) =>
		fakeRepository(job({ id, type: 'cache.refresh', payload: { everySeconds: 300 }, ...overrides }))
	const periodic = (handler: () => Promise<void>, everySeconds = 300) => ({
		periodicJobs: { 'cache.refresh': { everySeconds, run: handler } },
		random: () => 0.5,
	})
	const next = new Date(NOW.getTime() + 300_000)

	it('com sucesso, agenda a próxima em vez de terminar', async () => {
		const repository = claimed()
		const handler = jest.fn(async () => undefined)

		await expect(run(repository, {}, periodic(handler))).resolves.toMatchObject({ outcome: 'succeeded' })
		expect(handler).toHaveBeenCalledWith({ jobId: id, attempt: 1 })
		expect(repository.scheduleNextRun).toHaveBeenCalledWith(id, {
			runAt: next,
			everySeconds: 300,
			workerId: 'worker-1',
		})
		expect(repository.markSucceeded).not.toHaveBeenCalled()
	})

	it('sem tentativas, guarda o erro e espera o próximo intervalo', async () => {
		const repository = claimed({ attempts: 5 })

		const result = await run(
			repository,
			{},
			periodic(async () => Promise.reject(new Error('fora do ar')))
		)

		expect(result).toMatchObject({ outcome: 'failed' })
		expect(repository.scheduleNextRun).toHaveBeenCalledWith(id, {
			runAt: next,
			everySeconds: 300,
			error: 'Error: fora do ar',
			workerId: 'worker-1',
		})
		expect(repository.markFailed).not.toHaveBeenCalled()
	})

	it('a nova tentativa nunca espera mais que o intervalo', async () => {
		const repository = claimed({ attempts: 4 })

		await run(
			repository,
			{},
			periodic(async () => Promise.reject(new Error('x')), 60)
		)

		expect(repository.scheduleRetry).toHaveBeenCalledWith(
			id,
			expect.objectContaining({ runAt: new Date(NOW.getTime() + 60_000) })
		)
	})
})

describe('trava durante o job', () => {
	beforeEach(() => {
		jest.useFakeTimers()
		jest.clearAllMocks()
	})
	afterEach(() => jest.useRealTimers())

	const lasting = (seconds: number) => async () => new Promise<void>((done) => setTimeout(done, seconds * 1000))

	it('é renovada a cada terço do prazo e só enquanto o handler roda', async () => {
		const repository = fakeRepository(job())
		const running = run(repository, { 'email.send': lasting(300) })

		await jest.advanceTimersByTimeAsync(300_000)
		await expect(running).resolves.toMatchObject({ outcome: 'succeeded' })
		const renewals = repository.renewLock.mock.calls.length
		expect(renewals).toBeGreaterThanOrEqual(7)
		expect(repository.renewLock).toHaveBeenCalledWith('job-1', { now: NOW, lockSeconds: 120, workerId: 'worker-1' })

		await jest.advanceTimersByTimeAsync(300_000)
		expect(repository.renewLock).toHaveBeenCalledTimes(renewals)
	})

	it('falha ao renovar não interrompe o job: tenta de novo no próximo terço', async () => {
		const repository = fakeRepository(job())
		repository.renewLock.mockRejectedValueOnce(new Error('mongo fora'))
		const running = run(repository, { 'email.send': lasting(90) })

		await jest.advanceTimersByTimeAsync(90_000)
		await expect(running).resolves.toMatchObject({ outcome: 'succeeded' })
		expect(repository.renewLock).toHaveBeenCalledTimes(2)
	})

	it('trava perdida: para de renovar e não informa sucesso', async () => {
		const repository = fakeRepository(job())
		repository.renewLock.mockResolvedValue(false)
		repository.markSucceeded.mockResolvedValue(false)
		const running = run(repository, { 'email.send': lasting(200) })

		await jest.advanceTimersByTimeAsync(200_000)
		await expect(running).resolves.toMatchObject({ outcome: 'lockLost' })
		expect(repository.renewLock).toHaveBeenCalledTimes(1)
	})

	it('job que termina com uma renovação em andamento não é dado como trava perdida', async () => {
		const repository = fakeRepository(job())
		repository.renewLock.mockImplementation(() => new Promise((done) => setTimeout(() => done(false), 20_000)))
		const running = run(repository, { 'email.send': lasting(50) })

		await jest.advanceTimersByTimeAsync(100_000)
		await expect(running).resolves.toMatchObject({ outcome: 'succeeded' })
		expect(LogManager.warn).not.toHaveBeenCalled()
	})

	it('handler preso para de segurar o job depois de uma hora', async () => {
		const repository = fakeRepository(job())
		void run(repository, { 'email.send': () => new Promise(() => undefined) })

		await jest.advanceTimersByTimeAsync(JOB_MAX_RUN_SECONDS * 1000)
		const renewals = repository.renewLock.mock.calls.length
		await jest.advanceTimersByTimeAsync(JOB_MAX_RUN_SECONDS * 1000)
		expect(repository.renewLock).toHaveBeenCalledTimes(renewals)
	})
})
