/**
 * Quem pode entrar (login restrito) e quem é admin. Usado por `scripts/login-access.mjs`.
 * Guia: docs/operators/login-access.md. A regra do lado do app está em `src/useCases/shared/loginRestriction.ts`.
 */
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { recordOperatorAudit } from './audit.mjs'

/** Igual a `LOGIN_RESTRICTED_FLAG` em `src/useCases/shared/loginRestriction.ts`. */
export const LOGIN_RESTRICTED_FLAG = 'login_restricted'

const NICKNAME_MAX_LENGTH = 32
const ACTIVE = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }
const NOT_ALLOWED = { OR: [{ loginAllowedAt: null }, { loginAllowedAt: { isSet: false } }] }
const NOT_ADMIN = { OR: [{ role: 'USER' }, { role: null }, { role: { isSet: false } }] }

/** Tempo máximo de uma transação no app (padrão do Prisma): depois dele, nenhum login antigo grava sessão. */
const TRANSACTION_LIMIT_MS = 5000

/** Recusa esperada: a linha de comando mostra só a mensagem. */
export class LoginAccessError extends Error {}

export async function isLoginRestricted(prisma) {
	const latest = await prisma.featureFlag.findFirst({
		where: { key: LOGIN_RESTRICTED_FLAG },
		orderBy: { createdAt: 'desc' },
		select: { value: true },
	})
	return latest?.value === true
}

const countAdmins = (prisma, exceptId) =>
	prisma.user.count({ where: { role: 'ADMIN', ...ACTIVE, ...(exceptId && { id: { not: exceptId } }) } })

/** Banida, a conta não entraria, e admin não tem o botão de desfazer o banimento. */
export function assertNotBanned(user) {
	if (user?.bannedAt) throw new LoginAccessError('Conta banida. Desfaça antes em /admin, aba Moderação.')
}

/** Inclui a conta no prazo de exclusão: ela ainda entra, para decidir, e pode voltar. */
const findAccount = (prisma, email) => prisma.user.findUnique({ where: { email } })

async function endSessions(prisma, where) {
	const users = await prisma.user.findMany({ where, select: { id: true } })
	const ids = users.map(({ id }) => id)
	await prisma.user.updateMany({ where: { id: { in: ids } }, data: { sessionsRevokedAt: new Date() } })
	await prisma.activeSession.deleteMany({ where: { userId: { in: ids } } })
}

async function freeNickname(prisma, email) {
	const base =
		email
			.split('@')[0]
			.replace(/[^a-z0-9_-]+/g, '_')
			.replace(/^_+|_+$/g, '') || 'user'
	const first = base.slice(0, NICKNAME_MAX_LENGTH)
	if (!(await prisma.user.findUnique({ where: { nickname: first }, select: { id: true } }))) return first
	return `${base.slice(0, NICKNAME_MAX_LENGTH - 9)}_${randomBytes(4).toString('hex')}`
}

/**
 * Conta pronta para receber acesso. Quem opera responde pelo e-mail, então ele conta como confirmado, mas nada do que
 * foi cadastrado antes vale: numa conta não confirmada, senha, 2FA, aparelhos e até a exclusão podem ser de outra pessoa.
 */
async function trustedAccount(prisma, email) {
	const user = await findAccount(prisma, email)
	assertNotBanned(user)
	if (user?.emailVerifiedAt) return { user, needsPassword: !user.passwordHash && !user.googleLinkedAt }

	if (user) {
		const userId = user.id
		const now = new Date()
		const [updated] = await prisma.$transaction([
			prisma.user.update({
				where: { id: userId },
				data: {
					passwordHash: null,
					googleLinkedAt: null,
					googleSub: null,
					googleUnlinkedAt: null,
					pendingEmail: null,
					emailTokenHash: null,
					emailTokenPurpose: null,
					emailTokenExpiresAt: null,
					twoFactorEnabledAt: null,
					twoFactorSecretEnc: null,
					twoFactorPendingSecretEnc: null,
					twoFactorLastStep: null,
					deletedAt: null,
					emailVerifiedAt: now,
					sessionsRevokedAt: now,
				},
			}),
			prisma.activeSession.deleteMany({ where: { userId } }),
			prisma.twoFactorRecoveryCode.deleteMany({ where: { userId } }),
			prisma.pushSubscription.deleteMany({ where: { userId } }),
		])
		await recordOperatorAudit(prisma, { action: 'operator.credentials_discarded', targetUserId: userId })
		return { user: updated, needsPassword: true }
	}

	const created = await prisma.user.create({
		data: { email, nickname: await freeNickname(prisma, email), role: 'USER', emailVerifiedAt: new Date() },
	})
	await recordOperatorAudit(prisma, { action: 'operator.account_created', targetUserId: created.id })
	return { user: created, needsPassword: true }
}

export async function promoteAdmin(prisma, email) {
	const { user, needsPassword } = await trustedAccount(prisma, email)
	const from = user.role ?? 'USER'
	if (from !== 'ADMIN') {
		await prisma.user.update({ where: { id: user.id }, data: { role: 'ADMIN' } })
		await recordOperatorAudit(prisma, {
			action: 'operator.role_changed',
			targetUserId: user.id,
			metadata: { from, to: 'ADMIN' },
		})
	}
	return { nickname: user.nickname, needsPassword, changed: from !== 'ADMIN' }
}

export async function allowLogin(prisma, email) {
	const { user, needsPassword } = await trustedAccount(prisma, email)
	const changed = !user.loginAllowedAt
	if (changed) {
		await prisma.user.update({ where: { id: user.id }, data: { loginAllowedAt: new Date() } })
		await recordOperatorAudit(prisma, { action: 'operator.login_allowed', targetUserId: user.id })
	}
	return { nickname: user.nickname, needsPassword, changed }
}

export async function revokeLogin(prisma, email) {
	const user = await findAccount(prisma, email)
	if (!user) throw new LoginAccessError('Conta não encontrada.')
	if (user.role === 'ADMIN') {
		throw new LoginAccessError(
			'Admin sempre entra. Rebaixe antes: npm run change-user-role -- <email> USER [--confirm]'
		)
	}
	await prisma.user.update({ where: { id: user.id }, data: { loginAllowedAt: null } })
	await endSessions(prisma, { id: user.id })
	await recordOperatorAudit(prisma, { action: 'operator.login_revoked', targetUserId: user.id })
	return { nickname: user.nickname }
}

/** Ao ligar, encerra as sessões de quem não está liberado, e repete para os logins e cadastros que já corriam. */
export async function setLoginRestriction(prisma, value) {
	if (value && (await countAdmins(prisma)) === 0) {
		throw new LoginAccessError('Nenhum admin ativo. Crie um antes: npm run promote-admin -- <email> [--confirm]')
	}
	await prisma.featureFlag.create({ data: { key: LOGIN_RESTRICTED_FLAG, value } })
	await recordOperatorAudit(prisma, { action: 'operator.login_restriction_changed', metadata: { value } })
	if (!value) return
	const others = { AND: [NOT_ADMIN, NOT_ALLOWED] }
	await endSessions(prisma, others)
	await wait(TRANSACTION_LIMIT_MS)
	await endSessions(prisma, others)
}

export async function loginAccessStatus(prisma) {
	const [restricted, admins, allowed] = await Promise.all([
		isLoginRestricted(prisma),
		countAdmins(prisma),
		prisma.user.findMany({
			where: { AND: [ACTIVE, NOT_ADMIN, { loginAllowedAt: { not: null } }] },
			orderBy: { nickname: 'asc' },
			select: { nickname: true, email: true },
		}),
	])
	return { restricted, admins, allowed }
}

/** Com o login restrito, rebaixar não pode deixar o app sem admin, e quem não está liberado perde a sessão. */
export async function assertCanDemote(prisma, user) {
	if (user.role !== 'ADMIN' || !(await isLoginRestricted(prisma))) return
	if ((await countAdmins(prisma, user.id)) === 0) {
		throw new LoginAccessError('É o último admin e o login está restrito. Promova outra pessoa antes.')
	}
}

export async function endSessionsAfterDemotion(prisma, userId) {
	if (await isLoginRestricted(prisma)) await endSessions(prisma, { AND: [{ id: userId }, NOT_ALLOWED] })
}
