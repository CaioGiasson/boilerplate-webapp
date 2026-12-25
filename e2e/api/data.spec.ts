import { randomBytes } from 'node:crypto'
import { expect, request as playwrightRequest, test, type APIRequestContext } from '@playwright/test'
import { disconnectDb, deleteE2eUsers, deleteJobs, prismaClient, setRole } from '../support/db'
import { headersFor, json, login, logout, newUser, register, type E2eUser } from '../support/api'
import { E2E_BASE_URL, e2eDatabaseUrl } from '../support/env'
import { getPrismaClient, runInTransaction } from '../../src/managers/Db.manager'
import { periodicJobId } from '../../src/jobs/periodic'
import { PostponeJob } from '../../src/jobs/postponeJob'
import { processNextJob, type JobHandlers } from '../../src/jobs/processNextJob'
import { startJobWorker } from '../../src/jobs/worker'
import JobRepository from '../../src/repositories/Job.repository'
import UserRepository from '../../src/repositories/User.repository'
import { ensureIndexes } from '../../scripts/lib/extraIndexes.cjs'
import { totpCode, totpStep } from '../../src/utils/totp'

type Page<T> = { data: { items: T[]; pageInfo: { nextCursor: string | null; hasNext: boolean; limit: number } } }
type UserRow = { id: string; nickname: string; createdAt: string }
type AuditRow = { action: string; actorType: string; actor: { nickname: string | null } | null }

const contexts: APIRequestContext[] = []

/** Contexto de requisições com cookie jar próprio. */
async function newContext(): Promise<APIRequestContext> {
	const context = await playwrightRequest.newContext({ baseURL: E2E_BASE_URL })
	contexts.push(context)
	return context
}

test.beforeAll(async () => {
	process.env.DATABASE_URL = e2eDatabaseUrl()
	await deleteJobs()
})

test.afterAll(async () => {
	await Promise.all(contexts.map((context) => context.dispose()))
	await deleteJobs()
	await deleteE2eUsers()
	await getPrismaClient().$disconnect()
	await disconnectDb()
})

async function adminSession(request: APIRequestContext): Promise<E2eUser> {
	const admin = newUser()
	expect((await register(request, admin)).status()).toBe(201)
	await setRole(admin.email, 'ADMIN')
	return admin
}

test.describe('paginação por cursor no Mongo real (admin)', () => {
	test('keyset com busca por apelido (sem diferenciar caixa), ordem e página final', async ({ request }) => {
		const admin = await adminSession(request)
		const tag = randomBytes(3).toString('hex')
		const nicknames = ['a', 'b', 'c'].map((suffix) => `e2e_pg${tag}${suffix}`)
		for (const [index, nickname] of nicknames.entries()) {
			const other = { ...newUser(), nickname }
			expect((await register(await newContext(), other)).status(), `cadastro ${index}`).toBe(201)
		}
		const list = async (query: string) =>
			json<Page<UserRow>>(
				await request.get(`/api/v1/admin/users?${query}`, { headers: { 'x-forwarded-for': admin.ip } })
			)

		const first = await list(`q=${tag.toUpperCase()}&limit=2&order=asc`)
		expect(first.data.items).toHaveLength(2)
		expect(first.data.pageInfo.hasNext).toBe(true)
		expect(first.data.pageInfo.nextCursor).toBeTruthy()

		const second = await list(`q=${tag}&limit=2&order=asc&cursor=${first.data.pageInfo.nextCursor}`)
		expect(second.data.items).toHaveLength(1)
		expect(second.data.pageInfo).toMatchObject({ hasNext: false, nextCursor: null })

		expect((await list(`q=${encodeURIComponent('.*')}`)).data.items).toEqual([])
		expect((await list(`q=${encodeURIComponent(`${tag}|`)}`)).data.items).toEqual([])

		const seen = [...first.data.items, ...second.data.items].map((item) => item.nickname)
		expect(new Set(seen).size).toBe(3)
		expect(seen.sort()).toEqual(nicknames)
		// Crescente: cada página vem depois da anterior.
		expect(new Date(second.data.items[0].createdAt).getTime()).toBeGreaterThanOrEqual(
			new Date(first.data.items[1].createdAt).getTime()
		)

		const descending = await list(`q=${tag}&limit=10&order=desc`)
		expect(descending.data.items.map((item) => item.nickname)).toEqual([...seen.sort()].reverse())
	})

	test('limit e cursor inválidos são 400; usuário comum é 403', async ({ request }) => {
		const admin = await adminSession(request)
		const get = (query: string) =>
			request.get(`/api/v1/admin/users?${query}`, { headers: { 'x-forwarded-for': admin.ip } })

		expect((await get('limit=0')).status()).toBe(400)
		expect((await get('limit=101')).status()).toBe(400)
		expect((await get('cursor=lixo')).status()).toBe(400)

		const regular = newUser()
		const regularContext = await newContext()
		await register(regularContext, regular)
		expect(
			(await regularContext.get('/api/v1/admin/users', { headers: { 'x-forwarded-for': regular.ip } })).status()
		).toBe(403)
	})
})

test.describe('audit log no Mongo real', () => {
	test('ativar 2FA gera um evento listado para o admin, com o apelido de quem agiu e filtro por ação', async ({
		request,
	}) => {
		const admin = await adminSession(request)
		const actorContext = await newContext()
		const actor = newUser()
		expect((await register(actorContext, actor)).status()).toBe(201)

		const setup = await actorContext.post('/api/v1/users/me/2fa/setup', { headers: headersFor(actor), data: {} })
		const { secret } = (await json<{ data: { secret: string } }>(setup)).data
		const enable = await actorContext.post('/api/v1/users/me/2fa/enable', {
			headers: headersFor(actor),
			data: { code: totpCode(secret, totpStep()) },
		})
		expect(enable.status()).toBe(200)

		const filtered = await json<Page<AuditRow>>(
			await request.get('/api/v1/admin/audit-events?action=user.two_factor_enabled&limit=100', {
				headers: { 'x-forwarded-for': admin.ip },
			})
		)
		const mine = filtered.data.items.filter((item) => item.actor?.nickname === actor.nickname)
		expect(mine).toHaveLength(1)
		expect(mine[0]).toMatchObject({ action: 'user.two_factor_enabled', actorType: 'user' })
		// A API não devolve IP, requestId nem metadata.
		expect(JSON.stringify(filtered)).not.toContain('requestId')

		const invalid = await request.get('/api/v1/admin/audit-events?action=nao.existe', {
			headers: { 'x-forwarded-for': admin.ip },
		})
		expect(invalid.status()).toBe(400)
	})
})

test.describe('escritas concorrentes no Mongo real', () => {
	test('cinco transações no mesmo usuário terminam todas, e cada efeito sai uma vez só', async ({ request }) => {
		const account = newUser()
		expect((await register(request, account)).status()).toBe(201)
		const user = await prismaClient().user.findFirstOrThrow({ where: { email: account.email } })
		await prismaClient().user.update({ where: { id: user.id }, data: { name: '0' } })
		const attempts = Array.from({ length: 5 }, () => 0)
		const effects: number[] = []

		await Promise.all(
			attempts.map((_, index) =>
				runInTransaction(async (tx, afterCommit) => {
					attempts[index] += 1
					afterCommit(async () => effects.push(index))
					const { name } = await tx.user.findFirstOrThrow({ where: { id: user.id } })
					await tx.user.update({ where: { id: user.id }, data: { name: String(Number(name ?? 0) + 1) } })
				})
			)
		)

		const stored = await prismaClient().user.findFirstOrThrow({ where: { id: user.id } })
		expect(stored.name).toBe('5')
		expect(effects.toSorted((a, b) => a - b)).toEqual([0, 1, 2, 3, 4])
		// Sem conflito nenhum, este teste não provaria a nova tentativa.
		expect(attempts.some((count) => count > 1)).toBe(true)
	})

	test('logins simultâneos na mesma conta entram todos', async ({ request }) => {
		const account = newUser()
		expect((await register(request, account)).status()).toBe(201)

		const responses = await Promise.all(
			Array.from({ length: 5 }, async () => login(await newContext(), { ...account, ip: newUser().ip }))
		)

		expect(responses.map((response) => response.status())).toEqual([200, 200, 200, 200, 200])
	})

	test('cadastros simultâneos com o mesmo e-mail: um entra, os outros recebem 409', async () => {
		const account = newUser()
		const responses = await Promise.all(
			Array.from({ length: 4 }, async () => register(await newContext(), { ...account, ip: newUser().ip }))
		)

		expect(responses.map((response) => response.status()).sort()).toEqual([201, 409, 409, 409])
	})
})

test.describe('sessões e códigos no Mongo real', () => {
	test('saídas simultâneas encerram todas as sessões, mesmo com eventos vencidos na coleção', async () => {
		const accounts = Array.from({ length: 6 }, () => newUser())
		const sessions = await Promise.all(accounts.map(() => newContext()))
		const users = await Promise.all(
			accounts.map(async (account, index) => {
				expect((await register(sessions[index], account)).status()).toBe(201)
				return prismaClient().user.findFirstOrThrow({ where: { email: account.email } })
			})
		)
		const token = `e2e-vencido-${users[0].id}`
		await prismaClient().sessionEvent.createMany({
			data: Array.from({ length: 30 }, (_, index) => ({
				token: `${token}-${index}`,
				event: 'LOGOUT' as const,
				device: 'e2e',
				exp: new Date(0),
			})),
		})

		const responses = await Promise.all(accounts.map((account, index) => logout(sessions[index], account)))

		expect(responses.map((response) => response.status())).toEqual(accounts.map(() => 204))
		const left = await prismaClient().activeSession.count({ where: { userId: { in: users.map(({ id }) => id) } } })
		expect(left).toBe(0)
		await prismaClient().sessionEvent.deleteMany({ where: { token: { startsWith: token } } })
	})

	test('devolver o código anterior não desfaz um pedido mais novo', async ({ request }) => {
		const account = newUser()
		expect((await register(request, account)).status()).toBe(201)
		const repository = new UserRepository(prismaClient() as never)
		const previous = (await repository.findByEmail(account.email))!
		const challenge = { purpose: 'verify', expiresAt: new Date(Date.now() + 60_000) }

		await repository.setEmailChallenge(previous.id, { ...challenge, tokenHash: 'mais-novo' })
		await repository.restoreEmailChallenge('enviado', previous)
		expect((await repository.findByEmail(account.email))?.emailTokenHash).toBe('mais-novo')

		await repository.restoreEmailChallenge('mais-novo', previous)
		expect((await repository.findByEmail(account.email))?.emailTokenHash).toBe(previous.emailTokenHash)
	})
})

test.describe('fila de jobs no Mongo real', () => {
	const payload = { to: 'e2e@example.test', subject: 'Oi', text: 'Olá' }

	test('claim atômico: 5 workers disputando 1 job, só um leva', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		await repository.enqueue('email.send', payload)

		const claims = await Promise.all(
			Array.from({ length: 5 }, (_, index) =>
				repository.claimNext({ now: new Date(), lockSeconds: 60, workerId: `worker-${index}` })
			)
		)

		const winners = claims.filter((claim) => claim !== null)
		expect(winners).toHaveLength(1)
		expect(winners[0]).toMatchObject({ status: 'running', attempts: 1, type: 'email.send' })
	})

	test('tarefa periódica: duas instâncias criam uma só, uma executa por vez, e ela volta no intervalo', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		const now = new Date()
		const ensure = (everySeconds: number) => repository.ensurePeriodic('e2e.tick', { everySeconds, now })
		await Promise.all(Array.from({ length: 5 }, () => ensure(300)))
		expect(await prismaClient().job.count()).toBe(1)

		let runs = 0
		const run = async () => {
			runs += 1
			await new Promise((resolve) => setTimeout(resolve, 100))
		}
		const tick = (workerId: string, at = now) =>
			processNextJob({
				repository,
				handlers: {},
				periodicJobs: { 'e2e.tick': { everySeconds: 300, run } },
				workerId,
				now: () => at,
			})
		await Promise.all(['a', 'b', 'c', 'd'].map((workerId) => tick(workerId)))
		expect(runs).toBe(1)

		expect(await tick('a')).toEqual({ processed: false })
		await tick('b', new Date(now.getTime() + 300_000))
		expect(runs).toBe(2)

		// Troca de intervalo com a versão antiga ainda executando: ela agenda pelo intervalo dela, e a próxima conferência corrige.
		const row = () => prismaClient().job.findFirst({ where: { id: periodicJobId('e2e.tick') } })
		await repository.claimNext({ now: new Date(now.getTime() + 600_000), lockSeconds: 60, workerId: 'antiga' })
		await ensure(120)
		await repository.scheduleNextRun(periodicJobId('e2e.tick'), {
			runAt: new Date(now.getTime() + 86_400_000),
			everySeconds: 86_400,
			workerId: 'antiga',
		})
		await ensure(120)
		expect((await row())?.runAt).toEqual(new Date(now.getTime() + 120_000))

		// Intervalo menor adianta a próxima; `failed` (versão antiga que não conhece a tarefa) volta para a fila.
		const id = periodicJobId('e2e.tick')
		await ensure(60)
		expect((await row())?.runAt).toEqual(new Date(now.getTime() + 60_000))
		await prismaClient().job.updateMany({ where: { id }, data: { status: 'failed', attempts: 1, finishedAt: now } })
		await ensure(60)
		expect(await row()).toMatchObject({
			status: 'pending',
			attempts: 0,
			finishedAt: null,
			runAt: now,
		})
	})

	test('worker: tipo pesado no limite não segura os outros, e adiar não gasta tentativa', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		const enqueue = (type: string) => repository.enqueue(type as 'email.send', payload)
		const later = await enqueue('e2e.adiado')
		await enqueue('e2e.pesado')
		await enqueue('e2e.pesado')
		await enqueue('e2e.leve')

		const started: string[] = []
		let release = () => {}
		const heavy = new Promise<void>((resolve) => (release = resolve))
		const worker = startJobWorker({
			intervalMs: 50,
			handlers: {
				'e2e.pesado': async () => {
					started.push('pesado')
					await heavy
				},
				'e2e.leve': async () => void started.push('leve'),
				'e2e.adiado': async () => {
					throw new PostponeJob(600, 'ainda não')
				},
			} as JobHandlers,
		})
		try {
			await expect.poll(() => started).toEqual(['pesado', 'leve'])
			await expect
				.poll(() => prismaClient().job.findFirst({ where: { id: later } }))
				.toMatchObject({ status: 'pending', attempts: 0 })
			release()
			await expect.poll(() => started).toEqual(['pesado', 'leve', 'pesado'])
		} finally {
			release()
			await worker.stop()
		}
	})

	test('trava vencida: outro worker retoma o job e conta a segunda tentativa', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		await repository.enqueue('email.send', payload)
		const first = await repository.claimNext({ now: new Date(), lockSeconds: 60, workerId: 'morto' })
		expect(first?.attempts).toBe(1)

		// Dentro da trava ninguém pega; depois que ela vence, o job é retomado.
		expect(await repository.claimNext({ now: new Date(), lockSeconds: 60, workerId: 'outro' })).toBeNull()
		const later = new Date(Date.now() + 120_000)
		const retaken = await repository.claimNext({ now: later, lockSeconds: 60, workerId: 'outro' })

		expect(retaken).toMatchObject({ id: first?.id, attempts: 2, lockedBy: 'outro' })
	})

	test('retry só fica elegível depois do backoff; sucesso zera o payload', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		const id = await repository.enqueue('email.send', payload)
		const claimed = await repository.claimNext({ now: new Date(), lockSeconds: 60, workerId: 'w' })
		expect(claimed?.id).toBe(id)

		const runAt = new Date(Date.now() + 60_000)
		await repository.scheduleRetry(id, { runAt, error: 'provedor fora do ar', workerId: 'w' })
		expect(await repository.claimNext({ now: new Date(), lockSeconds: 60, workerId: 'w' })).toBeNull()

		const again = await repository.claimNext({
			now: new Date(runAt.getTime() + 1000),
			lockSeconds: 60,
			workerId: 'w',
		})
		expect(again).toMatchObject({ id, attempts: 2, lastError: 'provedor fora do ar' })

		await repository.markSucceeded(id, { now: new Date(), workerId: 'w' })
		const stored = await prismaClient().job.findFirst({ where: { id } })
		expect(stored).toMatchObject({ status: 'succeeded', payload: null, lockedBy: null })
		expect(await repository.countByStatus()).toMatchObject({ succeeded: 1, pending: 0, running: 0 })
	})

	test('job mais longo que a trava roda uma vez só', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		await repository.enqueue('email.send', payload)
		let runs = 0
		const handlers: JobHandlers = {
			'email.send': async () => {
				runs += 1
				await new Promise((done) => setTimeout(done, 2_500))
			},
		}
		const work = (workerId: string) => processNextJob({ repository, handlers, workerId, lockSeconds: 1 })

		const running = work('lento')
		for (let index = 0; index < 4; index += 1) {
			await new Promise((done) => setTimeout(done, 500))
			expect(await work('outro')).toEqual({ processed: false })
		}

		expect(await running).toMatchObject({ outcome: 'succeeded' })
		expect(runs).toBe(1)
	})

	test('quem perdeu a trava não conclui o job de outro worker', async () => {
		const repository = new JobRepository(prismaClient() as never)
		await deleteJobs()
		const id = await repository.enqueue('email.send', payload)
		await repository.claimNext({ now: new Date(), lockSeconds: 1, workerId: 'antigo' })
		const later = new Date(Date.now() + 5_000)
		await repository.claimNext({ now: later, lockSeconds: 60, workerId: 'novo' })

		expect(await repository.renewLock(id, { now: later, lockSeconds: 60, workerId: 'antigo' })).toBe(false)
		expect(await repository.markSucceeded(id, { now: later, workerId: 'antigo' })).toBe(false)
		expect(await prismaClient().job.findFirst({ where: { id } })).toMatchObject({
			status: 'running',
			lockedBy: 'novo',
		})
	})
})

test.describe('índices que o Prisma não declara, no Mongo real', () => {
	const collection = 'E2eIndexes'
	const ttl = { collection, name: 'ttl', key: { expiresAt: 1 as const }, expireAfterSeconds: 0 }
	const partial = {
		collection,
		name: 'document_unique',
		key: { document: 1 as const },
		unique: true,
		partialFilterExpression: { document: { $type: 'string' } },
	}
	const drop = () => prismaClient().$runCommandRaw({ drop: collection })
	const insert = (documents: object[]) => prismaClient().$runCommandRaw({ insert: collection, documents } as never)

	test.afterEach(drop)

	test('cria uma vez só, e mudar as opções vira aviso em vez de alterar o índice', async () => {
		const labels = [`${collection}.ttl`, `${collection}.document_unique`]
		expect(await ensureIndexes(prismaClient(), [ttl, partial])).toEqual({
			created: labels,
			existing: [],
			failed: [],
		})
		expect(await ensureIndexes(prismaClient(), [ttl, partial])).toEqual({
			created: [],
			existing: labels,
			failed: [],
		})

		const changed = await ensureIndexes(prismaClient(), [{ ...ttl, expireAfterSeconds: 60 }])
		expect(changed.failed).toEqual([
			{ index: labels[0], reason: expect.stringContaining(`db.${collection}.dropIndex('ttl')`) },
		])
	})

	test('o único parcial aceita vários sem o campo, e valor repetido é explicado sem ser mostrado', async () => {
		await insert([{}, { document: null }, {}])
		expect((await ensureIndexes(prismaClient(), [partial])).failed).toEqual([])
		await drop()

		await insert([{ document: 'repetido' }, { document: 'repetido' }])
		const [failure] = (await ensureIndexes(prismaClient(), [partial])).failed
		expect(failure.reason).toContain('valores repetidos')
		expect(failure.reason).not.toContain("'repetido'")
	})
})
