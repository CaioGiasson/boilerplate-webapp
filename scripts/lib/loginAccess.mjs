/**
 * Quem pode entrar (login restrito) e quem é admin. Usado por `scripts/login-access.mjs`.
 * Guia: docs/operators/login-access.md. A regra do lado do app está em `src/useCases/shared/loginRestriction.ts`.
 */
import { randomBytes } from 'node:crypto'
import { recordOperatorAudit } from './audit.mjs'

/** Igual a `LOGIN_RESTRICTED_FLAG` em `src/useCases/shared/loginRestriction.ts`. */
export const LOGIN_RESTRICTED_FLAG = 'login_restricted'

const NICKNAME_MAX_LENGTH = 32
const ACTIVE = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }
const NOT_ALLOWED = { OR: [{ loginAllowedAt: null }, { loginAllowedAt: { isSet: false } }] }
const NOT_ADMIN = { OR: [{ role: 'USER' }, { role: null }, { role: { isSet: false } }] }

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

const findAccount = (prisma, email) => prisma.user.findFirst({ where: { email, ...ACTIVE } })

async function requireAccount(prisma, email) {
	const user = await findAccount(prisma, email)
	if (!user) throw new LoginAccessError('Conta não encontrada.')
	return user
}

async function endSessions(prisma, where) {
	const users = await prisma.user.findMany({ where, select: { id: true } })
	const ids = users.map(({ id }) => id)
	await prisma.user.updateMany({ where: { id: { in: ids } }, data: { sessionsRevokedAt: new Date() } })
	await prisma.activeSession.deleteMany({ where: { userId: { in: ids } } })
	return ids.length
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
 * Conta pronta para receber acesso. Quem opera responde pelo e-mail, então ele conta como confirmado, mas nenhuma
 * senha anterior vale: numa conta não confirmada, ela pode ser de outra pessoa.
 */
async function trustedAccount(prisma, email) {
	const user = await findAccount(prisma, email)
	if (user?.emailVerifiedAt) return { user, needsPassword: !user.passwordHash && !user.googleLinkedAt }

	if (user) {
		const updated = await prisma.user.update({
			where: { id: user.id },
			data: {
				passwordHash: null,
				googleLinkedAt: null,
				pendingEmail: null,
				emailTokenHash: null,
				emailTokenPurpose: null,
				emailTokenExpiresAt: null,
				emailVerifiedAt: new Date(),
			},
		})
		await endSessions(prisma, { id: user.id })
		return { user: updated, needsPassword: true }
	}

	if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) {
		throw new LoginAccessError('Esta conta está no prazo de exclusão. A pessoa precisa cancelar a exclusão antes.')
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
	const user = await requireAccount(prisma, email)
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

/** Ao ligar, encerra as sessões de quem não está liberado. Repetir `on` faz isso de novo. */
export async function setLoginRestriction(prisma, value) {
	if (value && (await countAdmins(prisma)) === 0) {
		throw new LoginAccessError('Nenhum admin ativo. Crie um antes: npm run promote-admin -- <email> [--confirm]')
	}
	await prisma.featureFlag.create({ data: { key: LOGIN_RESTRICTED_FLAG, value } })
	const endedAccounts = value ? await endSessions(prisma, { AND: [NOT_ADMIN, NOT_ALLOWED] }) : 0
	await recordOperatorAudit(prisma, { action: 'operator.login_restriction_changed', metadata: { value } })
	return { endedAccounts }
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
