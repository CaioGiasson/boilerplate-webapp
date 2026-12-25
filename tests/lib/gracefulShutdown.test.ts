import { createServer, get, Agent, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import * as Db from '@/managers/Db.manager'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

// Cada teste carrega o módulo de novo; o ouvinte do anterior fecharia o servidor do seguinte.
const mockListeners: Array<() => void> = []
jest.mock('node:diagnostics_channel', () => {
	const actual = jest.requireActual<typeof import('node:diagnostics_channel')>('node:diagnostics_channel')
	return {
		subscribe: (...args: Parameters<typeof actual.subscribe>) => {
			actual.subscribe(...args)
			mockListeners.push(() => actual.unsubscribe(...args))
		},
	}
})

type Shutdown = typeof import('@/lib/gracefulShutdown')

describe('resolveShutdownTimeoutMs', () => {
	it('padrão 25 s; aceita segundos inteiros; ignora lixo', async () => {
		const { resolveShutdownTimeoutMs } = await import('@/lib/gracefulShutdown')
		expect(resolveShutdownTimeoutMs({} as never)).toBe(25_000)
		expect(resolveShutdownTimeoutMs({ SHUTDOWN_TIMEOUT_SECONDS: '60' } as never)).toBe(60_000)
		for (const bad of ['0', '-1', '1.5', 'abc', '']) {
			expect(resolveShutdownTimeoutMs({ SHUTDOWN_TIMEOUT_SECONDS: bad } as never)).toBe(25_000)
		}
	})
})

describe('desligamento', () => {
	const events: string[] = []
	const handlers = new Map<string, () => void>()
	let exited: Promise<number>
	let server: Server | undefined
	let shutdown: Shutdown

	beforeEach(async () => {
		events.length = 0
		handlers.clear()
		jest.resetModules()
		jest.spyOn(process, 'on').mockImplementation(((signal: string, handler: () => void) => {
			handlers.set(signal, handler)
			return process
		}) as never)
		exited = new Promise((resolve) => {
			jest.spyOn(process, 'exit').mockImplementation(((code: number) => {
				events.push(`exit ${code}`)
				resolve(code)
			}) as never)
		})
		const db: typeof Db = await import('@/managers/Db.manager')
		jest.spyOn(db, 'getPrismaClient').mockReturnValue({
			$disconnect: async () => void events.push('prisma desconectado'),
		} as never)
		shutdown = await import('@/lib/gracefulShutdown')
	})

	afterEach(() => {
		jest.restoreAllMocks()
		mockListeners.splice(0).forEach((stop) => stop())
		delete process.env.SHUTDOWN_TIMEOUT_SECONDS
		server?.closeAllConnections()
		server?.close()
		server = undefined
	})

	const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

	it('espera o job terminar, mesmo com sinal repetido, e só então desconecta o banco', async () => {
		shutdown.registerShutdownHook(async () => {
			await wait(100)
			events.push('job terminou')
		})
		shutdown.registerShutdownHook(async () => Promise.reject(new Error('outro hook falhou')))
		shutdown.registerGracefulShutdown()

		handlers.get('SIGINT')?.()
		handlers.get('SIGINT')?.()

		await exited
		await wait(50)
		expect(events).toEqual(['job terminou', 'prisma desconectado', 'exit 0'])
	})

	it('espera a resposta em andamento e recusa conexão nova', async () => {
		shutdown.registerGracefulShutdown()
		server = createServer((_request, response) => {
			setTimeout(() => response.end('ok'), 200)
		})
		await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))
		const options = {
			host: '127.0.0.1',
			port: (server.address() as AddressInfo).port,
			agent: new Agent({ keepAlive: true }),
		}
		const request = () =>
			new Promise<string>((resolve, reject) => {
				get(options, (response) => {
					response.resume()
					response.on('end', () => {
						events.push('resposta entregue')
						resolve('ok')
					})
				}).on('error', reject)
			})

		const pending = request()
		await wait(50)
		handlers.get('SIGTERM')?.()

		await expect(request()).rejects.toThrow('ECONNREFUSED')
		await expect(pending).resolves.toBe('ok')
		// Sem fechar as conexões ociosas, o keep-alive seguraria a saída por 5 s.
		await expect(Promise.race([exited, wait(2_000)])).resolves.toBe(0)
		expect(events).toEqual(['resposta entregue', 'prisma desconectado', 'exit 0'])
	})

	it('fecha o servidor que só recebe a primeira requisição durante o desligamento', async () => {
		shutdown.registerShutdownHook(async () => {
			await wait(200)
		})
		shutdown.registerGracefulShutdown()
		server = createServer((_request, response) => response.end('ok'))
		await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve))

		handlers.get('SIGTERM')?.()
		await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)

		expect(server.listening).toBe(false)
		await expect(exited).resolves.toBe(0)
	})

	it('sai com código 1 quando o trabalho passa do limite', async () => {
		process.env.SHUTDOWN_TIMEOUT_SECONDS = '1'
		shutdown.registerShutdownHook(() => new Promise(() => undefined))
		shutdown.registerGracefulShutdown()

		handlers.get('SIGTERM')?.()

		await expect(exited).resolves.toBe(1)
		expect(events).toEqual(['exit 1'])
	})
})
