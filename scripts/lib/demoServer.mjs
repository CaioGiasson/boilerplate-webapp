/** Sobe a demo inteira: MongoDB em memória, serviços simulados, dados de exemplo e o app em modo dev. */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { MongoMemoryReplSet } from 'mongodb-memory-server-core'
import { DEMO_ACCOUNTS, seedDemo } from './demoData.mjs'

const require = createRequire(import.meta.url)
const { buildDemoEnv, readEnvKeys } = require('./demoEnv.cjs')
const { startFakeServices } = require('./fakeServices.cjs')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const MONGO_VERSION = '7.0.14'
const READY_TIMEOUT_MS = 120_000

/** Assíncrono de propósito: este processo lê a saída do mongod, que trava com o buffer cheio. */
async function runNode(args, env) {
	const child = spawn(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit'] })
	const [status] = await once(child, 'exit')
	if (status !== 0) throw new Error(`Falhou: node ${args.join(' ')}`)
}

async function startMongo() {
	try {
		return await MongoMemoryReplSet.create({ binary: { version: MONGO_VERSION }, replSet: { count: 1 } })
	} catch (error) {
		throw new Error(
			'O MongoDB em memória não subiu. Sem internet para baixá-lo, aponte MONGOMS_SYSTEM_BINARY para um `mongod` instalado (docs/operators/demo.md).',
			{ cause: error }
		)
	}
}

/** Sem isto, outro app já rodando na porta responderia no lugar da demo. */
async function assertPortFree(port) {
	const probe = createServer()
	probe.listen(port, 'localhost')
	await once(probe, 'listening')
	probe.close()
	await once(probe, 'close')
}

async function waitUntilReady(app, origin) {
	const deadline = Date.now() + READY_TIMEOUT_MS
	while (Date.now() < deadline) {
		if (app.exitCode !== null || app.signalCode !== null) throw new Error('O app parou antes de responder.')
		const response = await fetch(`${origin}/api/ping`).catch(() => null)
		if (response?.ok) return
		await sleep(500)
	}
	throw new Error('O app não respondeu a tempo.')
}

/**
 * @param {{ port: number, log?: (message: string) => void }} options os serviços simulados ficam em `port + 1`. Ctrl+C encerra tudo e sai.
 * @returns {Promise<{ origin: string, mailboxUrl: string, crashed: Promise<void>, stop: () => Promise<void> }>}
 */
export async function startDemo({ port, log = console.log }) {
	const cleanups = []
	let stopping
	/** Quem chama de novo espera o mesmo encerramento: sair antes deixaria o mongod rodando. */
	const stop = () => {
		stopping ??= (async () => {
			while (cleanups.length > 0) await cleanups.pop()()
		})()
		return stopping
	}
	let interrupted = false
	for (const signal of ['SIGINT', 'SIGTERM']) {
		process.on(signal, () => {
			interrupted = true
			void stop().then(() => process.exit(0))
		})
	}

	try {
		await assertPortFree(port)
		const fakes = await startFakeServices({
			port: port + 1,
			googleAccounts: Object.values(DEMO_ACCOUNTS).map(({ email }) => email),
		})
		cleanups.push(fakes.close)

		log('Subindo o MongoDB em memória (na primeira vez ele é baixado e pode demorar)...')
		const mongo = await startMongo()
		cleanups.push(() => mongo.stop())

		const databaseUrl = new URL(mongo.getUri('demo'))
		databaseUrl.searchParams.set('directConnection', 'true')
		const env = buildDemoEnv({
			inherited: process.env,
			envKeys: readEnvKeys(ROOT),
			databaseUrl: databaseUrl.toString(),
			port,
			fakesOrigin: fakes.origin,
		})

		log('Criando as coleções e os dados de exemplo...')
		await runNode(['prisma/merge.mjs'], env)
		const prismaCli = require.resolve('prisma/build/index.js')
		await runNode([prismaCli, 'generate'], env)
		await runNode([prismaCli, 'db', 'push', '--skip-generate'], env)
		await runNode(['scripts/ensure-indexes.mjs'], env)
		await seedDemo(env)

		log('Subindo o app...')
		const nextBin = require.resolve('next/dist/bin/next')
		const app = spawn(process.execPath, [nextBin, 'dev', '-p', String(port), '-H', 'localhost'], {
			cwd: ROOT,
			env,
			stdio: ['ignore', 'ignore', 'inherit'],
		})
		const exited = once(app, 'exit')
		const crashed = new Promise((resolve) => app.once('exit', () => !stopping && resolve()))
		cleanups.push(() => {
			app.kill('SIGINT')
			return exited
		})

		const origin = env.APP_BASE_URL
		await waitUntilReady(app, origin)
		return { origin, mailboxUrl: fakes.origin, crashed, stop }
	} catch (error) {
		await stop()
		// O encerramento pedido derruba o que ainda subia: não é erro, e o processo já vai sair.
		if (interrupted) return new Promise(() => {})
		if (error.code === 'EADDRINUSE') {
			throw new Error(`A porta ${error.port} está em uso. Escolha outra: DEMO_PORT=3120 (usa também a seguinte).`)
		}
		throw error
	}
}

export function demoPort() {
	const port = Number(process.env.DEMO_PORT?.trim() || 3110)
	if (!Number.isInteger(port) || port < 1 || port > 65534)
		throw new Error('DEMO_PORT deve ser uma porta de 1 a 65534.')
	return port
}
