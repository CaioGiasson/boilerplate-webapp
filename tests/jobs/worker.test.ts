import { isJobWorkerEnabled, resolvePollIntervalMs, startJobWorker } from '@/jobs/worker'
import { buildJobHandlers } from '@/jobs/registry'
import { processNextJob } from '@/jobs/processNextJob'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))
jest.mock('@/managers/Db.manager', () => ({
	runWithoutTransaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn({})),
}))
const ensurePeriodic = jest.fn(async () => undefined)
jest.mock('@/repositories/Job.repository', () => ({
	__esModule: true,
	default: jest.fn(() => ({ ensurePeriodic })),
}))
jest.mock('@/jobs/processNextJob', () => ({ processNextJob: jest.fn() }))
const send = jest.fn()
jest.mock('@/services/Email/Email.service', () => ({
	getEmailService: () => ({ send: (...args: unknown[]) => send(...args) }),
}))

const mockedProcess = processNextJob as jest.Mock

type ProcessInput = Parameters<typeof processNextJob>[0]

/** Fila em memória que respeita `skipTypes`; cada job dura o que a sua promessa durar. */
function queueOf(jobs: { type: string; done: Promise<void>; saveFails?: boolean }[]) {
	const started: string[] = []
	mockedProcess.mockImplementation(async ({ skipTypes = [], onClaimed }: ProcessInput) => {
		const index = jobs.findIndex(({ type }) => !skipTypes.includes(type))
		if (index < 0) return { processed: false }
		const [job] = jobs.splice(index, 1)
		started.push(job.type)
		onClaimed?.(job as never)
		await job.done
		if (job.saveFails) throw new Error('mongo fora')
		return { processed: true }
	})
	return started
}

function deferred() {
	let finish: () => void = () => undefined
	const done = new Promise<void>((resolve) => (finish = resolve))
	return { done, finish }
}

describe('configuração do worker', () => {
	it('intervalo: padrão 5 s; aceita >= 500 ms; ignora lixo', () => {
		expect(resolvePollIntervalMs({})).toBe(5000)
		expect(resolvePollIntervalMs({ JOBS_POLL_INTERVAL_MS: '1500' } as never)).toBe(1500)
		for (const bad of ['499', '0', '-1', 'abc', '1.5', '']) {
			expect(resolvePollIntervalMs({ JOBS_POLL_INTERVAL_MS: bad } as never)).toBe(5000)
		}
	})

	it('liga por padrão, desliga com JOBS_WORKER=off e nunca roda nos testes', () => {
		expect(isJobWorkerEnabled({ NODE_ENV: 'production' } as never)).toBe(true)
		expect(isJobWorkerEnabled({ NODE_ENV: 'production', JOBS_WORKER: 'OFF' } as never)).toBe(false)
		expect(isJobWorkerEnabled({ NODE_ENV: 'production', JOBS_WORKER: 'on' } as never)).toBe(true)
		expect(isJobWorkerEnabled({ NODE_ENV: 'test' } as never)).toBe(false)
	})
})

describe('laço do worker', () => {
	beforeEach(() => {
		jest.useFakeTimers()
		mockedProcess.mockReset()
	})

	afterEach(() => {
		jest.useRealTimers()
	})

	it('esvazia a fila de uma vez e só volta a consultar depois do intervalo', async () => {
		const done = Promise.resolve()
		const started = queueOf([
			{ type: 'a', done },
			{ type: 'a', done },
			{ type: 'a', done },
		])
		const worker = startJobWorker({ handlers: {}, intervalMs: 1000, workerId: 'w1' })

		expect(mockedProcess).not.toHaveBeenCalled()
		await jest.advanceTimersByTimeAsync(1000)
		expect(started).toEqual(['a', 'a', 'a'])
		expect(mockedProcess.mock.calls[0][0]).toMatchObject({
			workerId: expect.stringMatching(/^w1-/),
			handlers: {},
		})
		const identities = mockedProcess.mock.calls.map(([input]) => input.workerId)
		expect(new Set(identities).size).toBe(identities.length)

		const calls = mockedProcess.mock.calls.length
		await jest.advanceTimersByTimeAsync(999)
		expect(mockedProcess).toHaveBeenCalledTimes(calls)
		await jest.advanceTimersByTimeAsync(1)
		expect(mockedProcess).toHaveBeenCalledTimes(calls + 1)
		await worker.stop()
	})

	it('tipo no limite espera a vez, sem segurar os outros', async () => {
		const heavy = deferred()
		const started = queueOf([
			{ type: 'pesado', done: heavy.done },
			{ type: 'pesado', done: Promise.resolve() },
			{ type: 'leve', done: Promise.resolve() },
			{ type: 'leve', done: Promise.resolve() },
		])
		const worker = startJobWorker({ handlers: {}, intervalMs: 1000 })

		await jest.advanceTimersByTimeAsync(1000)
		expect(started).toEqual(['pesado', 'leve', 'leve'])

		heavy.finish()
		await jest.advanceTimersByTimeAsync(0)
		expect(started).toEqual(['pesado', 'leve', 'leve', 'pesado'])
		await worker.stop()
	})

	it('o limite do tipo pode ser maior que 1', async () => {
		const heavy = deferred()
		const started = queueOf(Array.from({ length: 3 }, () => ({ type: 'pesado', done: heavy.done })))
		const worker = startJobWorker({ handlers: {}, limits: { pesado: 2 }, intervalMs: 1000 })

		await jest.advanceTimersByTimeAsync(3000)
		expect(started).toHaveLength(2)

		heavy.finish()
		await worker.stop()
	})

	it('falha ao gravar o resultado libera a vaga do tipo', async () => {
		const started = queueOf([
			{ type: 'a', done: Promise.resolve(), saveFails: true },
			{ type: 'a', done: Promise.resolve() },
		])
		const worker = startJobWorker({ handlers: {}, intervalMs: 1000 })

		await jest.advanceTimersByTimeAsync(1000)
		expect(started).toEqual(['a', 'a'])
		await worker.stop()
	})

	it('confere as tarefas periódicas ao começar e depois uma vez por minuto', async () => {
		mockedProcess.mockResolvedValue({ processed: false })
		ensurePeriodic.mockClear()
		const periodicJobs = { 'cache.refresh': { everySeconds: 300, run: jest.fn() } }
		const worker = startJobWorker({ handlers: {}, periodicJobs, intervalMs: 1000 })

		await jest.advanceTimersByTimeAsync(30_000)
		expect(ensurePeriodic).toHaveBeenCalledTimes(1)
		expect(ensurePeriodic).toHaveBeenCalledWith('cache.refresh', { everySeconds: 300, now: expect.any(Date) })
		await jest.advanceTimersByTimeAsync(40_000)
		expect(ensurePeriodic).toHaveBeenCalledTimes(2)
		await worker.stop()
	})

	it('tarefa periódica com problema não para as outras nem a fila', async () => {
		const started = queueOf([{ type: 'a', done: Promise.resolve() }])
		ensurePeriodic.mockClear()
		ensurePeriodic.mockRejectedValueOnce(new Error('recusada'))
		const run = jest.fn()
		const worker = startJobWorker({
			handlers: {},
			periodicJobs: {
				quebrada: { everySeconds: 60, run },
				boa: { everySeconds: 60, run },
				nan: { everySeconds: NaN, run },
			},
			intervalMs: 1000,
		})

		await jest.advanceTimersByTimeAsync(1000)
		expect((ensurePeriodic.mock.calls as unknown[][]).map(([name]) => name)).toEqual(['quebrada', 'boa'])
		expect(started).toEqual(['a'])
		await worker.stop()
	})

	it('erro do banco não derruba o laço: loga e tenta no próximo intervalo', async () => {
		mockedProcess.mockRejectedValueOnce(new Error('mongo fora')).mockResolvedValue({ processed: false })
		const worker = startJobWorker({ handlers: {}, intervalMs: 1000 })

		await jest.advanceTimersByTimeAsync(1000)
		expect(mockedProcess).toHaveBeenCalledTimes(1)
		await jest.advanceTimersByTimeAsync(1000)
		expect(mockedProcess).toHaveBeenCalledTimes(2)
		await worker.stop()
	})

	it('stop espera o job em andamento e não agenda mais nada', async () => {
		const { done, finish } = deferred()
		const started = queueOf([
			{ type: 'a', done },
			{ type: 'a', done },
		])
		const worker = startJobWorker({ handlers: {}, intervalMs: 1000 })
		await jest.advanceTimersByTimeAsync(1000)

		let stopped = false
		const stopping = worker.stop().then(() => (stopped = true))
		await jest.advanceTimersByTimeAsync(0)
		expect(stopped).toBe(false)

		finish()
		await stopping
		expect(stopped).toBe(true)

		await jest.advanceTimersByTimeAsync(5000)
		expect(started).toEqual(['a'])
	})
})

describe('registro de handlers', () => {
	it('email.send entrega o payload ao serviço de e-mail e propaga a falha (para o retry)', async () => {
		const handlers = buildJobHandlers()
		const payload = { to: 'ada@example.com', subject: 'Oi', text: 'Olá' }

		await handlers['email.send']?.(payload, { jobId: 'j1', attempt: 1 })
		expect(send).toHaveBeenCalledWith(payload)

		send.mockRejectedValueOnce(new Error('brevo 503'))
		await expect(handlers['email.send']?.(payload, { jobId: 'j1', attempt: 2 })).rejects.toThrow('brevo 503')
	})
})
