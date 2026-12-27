import { GET } from '@/app/api/ready/route'
import { getPrismaClient, pingDatabase } from '@/managers/Db.manager'

const runCommand = jest.fn()

beforeEach(() => {
	runCommand.mockReset()
	jest.spyOn(getPrismaClient(), '$runCommandRaw').mockImplementation(runCommand)
})

afterEach(() => {
	delete process.env.APP_COMMIT
	jest.restoreAllMocks()
})

describe('GET /api/ready', () => {
	it('com o banco no ar, responde 200 com o commit e sem cache', async () => {
		process.env.APP_COMMIT = 'abc123'
		runCommand.mockResolvedValue({ ok: 1 })

		const response = await GET()

		expect(response.status).toBe(200)
		expect(response.headers.get('Cache-Control')).toBe('no-store')
		await expect(response.json()).resolves.toEqual({ success: true, message: 'Ready', data: { commit: 'abc123' } })
	})

	it('sem o banco, responde 503 sem contar o motivo', async () => {
		runCommand.mockRejectedValue(new Error('mongodb://user:pass@mongo'))

		const response = await GET()

		expect(response.status).toBe(503)
		await expect(response.json()).resolves.toEqual({
			success: false,
			message: 'Not ready',
			code: 'NOT_READY',
			data: { commit: null },
		})
	})
})

describe('pingDatabase', () => {
	it('divide uma consulta entre chamadas simultâneas e consulta de novo depois', async () => {
		runCommand.mockResolvedValue({ ok: 1 })

		await Promise.all([pingDatabase(1000), pingDatabase(1000)])
		expect(runCommand).toHaveBeenCalledTimes(1)

		await pingDatabase(1000)
		expect(runCommand).toHaveBeenCalledTimes(2)
	})

	it('falha quando o banco não responde no prazo', async () => {
		let answer: (value: unknown) => void = () => undefined
		runCommand.mockReturnValue(new Promise((resolve) => (answer = resolve)))

		await expect(pingDatabase(1)).rejects.toThrow('timed out')
		answer({ ok: 1 })
	})
})
