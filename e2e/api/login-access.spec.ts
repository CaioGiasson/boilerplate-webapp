import { execFile } from 'node:child_process'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, test, type APIRequestContext } from '@playwright/test'
import {
	clearLoginRestriction,
	deleteE2eUsers,
	disconnectDb,
	markDeleted,
	markEmailVerified,
	prismaClient,
} from '../support/db'
import { E2E_FAKES_URL, e2eDatabaseUrl } from '../support/env'
import { headersFor, json, login, me, newUser, register, type E2eUser } from '../support/api'

const root = resolve(__dirname, '../..')

/** Roda o comando como quem opera, contra o banco dos testes e com o app no ar. */
async function operator(...args: string[]): Promise<{ ok: boolean; output: string }> {
	const [script, ...rest] = args
	const run = promisify(execFile)(process.execPath, [resolve(root, 'scripts', script), ...rest], {
		cwd: root,
		env: { ...process.env, DATABASE_URL: e2eDatabaseUrl(), ENVIRONMENT: 'dev', NODE_ENV: 'development' },
	})
	return run.then(
		({ stdout, stderr }) => ({ ok: true, output: stdout + stderr }),
		(error: { stdout: string; stderr: string }) => ({ ok: false, output: error.stdout + error.stderr })
	)
}

const access = (command: string, value: string) => operator('login-access.mjs', command, value)

async function setPasswordByEmail(request: APIRequestContext, user: E2eUser): Promise<void> {
	await request.post('/api/v1/auth/password/forgot', { headers: headersFor(user), data: { email: user.email } })
	let token: string | undefined
	await expect
		.poll(async () => {
			const messages = await json<{ to: string[]; text: string }[]>(
				await request.get(`${E2E_FAKES_URL}/messages`)
			)
			token = messages.find(({ to }) => to.includes(user.email))?.text.match(/reset-password\?token=(\w+)/)?.[1]
			return token
		})
		.toBeTruthy()
	const reset = await request.post('/api/v1/auth/password/reset', {
		headers: headersFor(user),
		data: { token, newPassword: user.password, newPasswordConfirmation: user.password },
	})
	expect(reset.status()).toBe(200)
}

const auditActions = async (email: string) => {
	const { id } = await prismaClient().user.findUniqueOrThrow({ where: { email } })
	const events = await prismaClient().auditEvent.findMany({
		where: { targetUserId: id },
		orderBy: { createdAt: 'asc' },
	})
	return events.map(({ action }) => action).filter((action) => action.startsWith('operator.'))
}

test.beforeEach(deleteE2eUsers)

test.afterEach(async () => {
	await clearLoginRestriction()
	await prismaClient().auditEvent.deleteMany({ where: { action: 'operator.login_restriction_changed' } })
	await deleteE2eUsers()
})

test.afterAll(disconnectDb)

test('login restrito: sem reiniciar, só entram admins e pessoas liberadas', async ({
	request,
	playwright,
	baseURL,
}) => {
	const member = newUser()
	expect((await register(request, member)).status()).toBe(201)
	await markEmailVerified(member.email)

	const refused = await access('restrict-login', 'on')
	expect(refused).toMatchObject({ ok: false, output: expect.stringContaining('promote-admin') })
	expect((await me(request, member)).status()).toBe(200)

	const admin = newUser()
	expect(await access('promote-admin', admin.email)).toMatchObject({
		ok: true,
		output: expect.stringContaining('Esqueci minha senha'),
	})
	expect(await auditActions(admin.email)).toEqual(['operator.account_created', 'operator.role_changed'])

	expect((await access('restrict-login', 'on')).ok).toBe(true)

	// Quem não está na lista perde a sessão e não volta; o cadastro fecha.
	expect((await me(request, member)).status()).toBe(401)
	const denied = await login(request, member)
	expect(denied.status()).toBe(403)
	expect(await json(denied)).toMatchObject({ code: 'LOGIN_RESTRICTED' })
	expect((await register(request, newUser())).status()).toBe(403)

	// O admin criado por comando define a senha pelo e-mail e entra.
	const adminContext = await playwright.request.newContext({ baseURL })
	await setPasswordByEmail(adminContext, admin)
	expect((await login(adminContext, admin)).status()).toBe(200)

	expect((await access('user-allow', member.email)).ok).toBe(true)
	expect((await login(request, member)).status()).toBe(200)

	expect((await access('user-revoke', member.email)).ok).toBe(true)
	expect((await me(request, member)).status()).toBe(401)
	expect((await login(request, member)).status()).toBe(403)
	expect(await auditActions(member.email)).toEqual(['operator.login_allowed', 'operator.login_revoked'])

	// Nem o último admin pode ser rebaixado, nem um admin sair da lista.
	const refusal = (reason: string) => ({ ok: false, output: expect.stringContaining(reason) })
	expect(await operator('change-user-role.mjs', admin.email, 'USER')).toMatchObject(refusal('último admin'))
	expect(await access('user-revoke', admin.email)).toMatchObject(refusal('Admin sempre entra'))
	expect(await operator('toggle-feature-flag.mjs', 'login_restricted')).toMatchObject(refusal('restrict-login'))

	// Com outro admin, o rebaixado que não está liberado perde a sessão.
	expect((await access('promote-admin', member.email)).ok).toBe(true)
	expect((await operator('change-user-role.mjs', admin.email, 'USER')).ok).toBe(true)
	expect((await me(adminContext, admin)).status()).toBe(401)
	expect((await operator('change-user-role.mjs', member.email, 'USER')).ok).toBe(false)

	// No prazo de exclusão, liberar deixa entrar para decidir, e revogar tira de novo.
	await markDeleted(admin.email)
	expect((await login(adminContext, admin)).status()).toBe(403)
	expect((await access('user-allow', admin.email)).ok).toBe(true)
	expect((await login(adminContext, admin)).status()).toBe(200)
	expect((await access('user-revoke', admin.email)).ok).toBe(true)
	expect((await login(adminContext, admin)).status()).toBe(403)

	expect((await access('restrict-login', 'off')).ok).toBe(true)
	expect((await login(request, member)).status()).toBe(200)
	await adminContext.dispose()
})

test('liberar conta não confirmada descarta a senha e as sessões de quem a cadastrou', async ({ request }) => {
	const squatted = newUser()
	expect((await register(request, squatted)).status()).toBe(201)

	const { id: userId } = await prismaClient().user.update({
		where: { email: squatted.email },
		data: { twoFactorEnabledAt: new Date(), twoFactorSecretEnc: 'x', deletedAt: new Date() },
	})
	await prismaClient().twoFactorRecoveryCode.create({ data: { userId, codeHash: 'x' } })
	await prismaClient().pushSubscription.create({
		data: { userId, endpoint: `https://push.example/${userId}`, p256dh: 'x', auth: 'x' },
	})

	expect((await access('user-allow', squatted.email)).output).toContain('Esqueci minha senha')

	expect((await me(request, squatted)).status()).toBe(401)
	expect((await login(request, squatted)).status()).toBe(401)
	expect(await prismaClient().twoFactorRecoveryCode.count({ where: { userId } })).toBe(0)
	expect(await prismaClient().pushSubscription.count({ where: { userId } })).toBe(0)
	expect(await auditActions(squatted.email)).toEqual(['operator.credentials_discarded', 'operator.login_allowed'])

	await setPasswordByEmail(request, squatted)
	expect((await login(request, squatted)).status()).toBe(200)
	expect((await me(request, squatted)).status()).toBe(200)
})
