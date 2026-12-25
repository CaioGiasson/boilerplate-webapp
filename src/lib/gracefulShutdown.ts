import { subscribe } from 'node:diagnostics_channel'
import type { Server } from 'node:http'
import type { EnvVars } from '@/config/env'
import { getPrismaClient } from '@/managers/Db.manager'
import LogManager from '@/managers/Log.manager'

const DEFAULT_TIMEOUT_SECONDS = 25
const IDLE_CONNECTIONS_INTERVAL_MS = 100

let registered = false
let shuttingDown = false
const shutdownHooks: Array<() => Promise<void>> = []
const httpServers = new Set<Server>()
const closingServers: Array<Promise<void>> = []

/** Roda antes de desconectar o Prisma (ex.: parar o worker de jobs). Falha de um hook não impede os outros. */
export function registerShutdownHook(hook: () => Promise<void>): void {
	shutdownHooks.push(hook)
}

/** Espera máxima antes de sair à força (`SHUTDOWN_TIMEOUT_SECONDS`, inteiro a partir de 1; padrão 25). */
export function resolveShutdownTimeoutMs(env: EnvVars = process.env): number {
	const parsed = Number(env.SHUTDOWN_TIMEOUT_SECONDS)
	return (Number.isInteger(parsed) && parsed >= 1 ? parsed : DEFAULT_TIMEOUT_SECONDS) * 1000
}

/**
 * Com `NEXT_MANUAL_SIG_HANDLE` o Next não fecha mais o servidor HTTP, e ele não expõe o objeto. O canal de
 * diagnóstico do Node entrega o servidor na primeira requisição. Se ela só chegar durante o desligamento, o
 * servidor é fechado ali.
 */
function trackHttpServers(): void {
	subscribe('http.server.request.start', (message) => {
		const { server } = message as { server: Server }
		if (httpServers.has(server)) return
		httpServers.add(server)
		if (shuttingDown) closingServers.push(closeHttpServer(server))
	})
}

/** Recusa conexões novas e espera as respostas em andamento. */
async function closeHttpServer(server: Server): Promise<void> {
	const closed = new Promise<void>((resolve) => server.close(() => resolve()))
	// Uma conexão keep-alive que termina a resposta agora só fecharia no timeout dela.
	const timer = setInterval(() => server.closeIdleConnections(), IDLE_CONNECTIONS_INTERVAL_MS)
	await closed
	clearInterval(timer)
}

async function finishWork(): Promise<void> {
	closingServers.push(...[...httpServers].map(closeHttpServer))
	const results = await Promise.allSettled(shutdownHooks.map(async (hook) => hook()))
	for (const result of results) {
		if (result.status === 'rejected') LogManager.error('Graceful shutdown: hook failed', result.reason)
	}
	await Promise.all(closingServers)

	LogManager.info('Graceful shutdown: disconnecting Prisma')
	try {
		await getPrismaClient().$disconnect()
		LogManager.info('Graceful shutdown: Prisma disconnected')
	} catch (error: unknown) {
		LogManager.error('Graceful shutdown: Prisma disconnect failed', error)
	}
}

async function shutdown(signal: string): Promise<void> {
	if (shuttingDown) {
		return
	}
	shuttingDown = true
	const timeoutMs = resolveShutdownTimeoutMs()

	LogManager.info(`Graceful shutdown: received ${signal}`, { timeoutMs })
	const deadline = setTimeout(() => {
		LogManager.error('Graceful shutdown: timed out, exiting with work in progress', { timeoutMs })
		process.exit(1)
	}, timeoutMs)

	await finishWork()
	clearTimeout(deadline)
	process.exit(0)
}

/** Registers SIGTERM/SIGINT handlers (Node server started by `next start`). REL-03 */
export function registerGracefulShutdown(): void {
	if (registered || process.env.NEXT_RUNTIME === 'edge') {
		return
	}
	registered = true
	trackHttpServers()

	// `on`, não `once`: Ctrl+C chega repetido (terminal e `next-port.mjs`), e sem handler o segundo mataria o processo.
	for (const signal of ['SIGTERM', 'SIGINT'] as const) {
		process.on(signal, () => void shutdown(signal))
	}
}
