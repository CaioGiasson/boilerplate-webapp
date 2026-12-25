import { PrismaClient } from '@prisma/client'
import { e2eDatabaseUrl } from './env'

/** Prefixo das contas dos testes: a limpeza só apaga o que começa com ele. */
export const E2E_NICKNAME_PREFIX = 'e2e_'

let client: PrismaClient | undefined

export function prismaClient(): PrismaClient {
	client ??= new PrismaClient({ datasourceUrl: e2eDatabaseUrl() })
	return client
}

/** Equivale a abrir o link do e-mail de verificação (o caminho pelo e-mail está em `ui/onboarding.spec.ts`). */
export async function markEmailVerified(email: string): Promise<void> {
	await prismaClient().user.updateMany({ where: { email }, data: { emailVerifiedAt: new Date() } })
}

/** Conta no prazo de exclusão, sem passar pela tela. */
export async function markDeleted(email: string): Promise<void> {
	await prismaClient().user.updateMany({ where: { email }, data: { deletedAt: new Date() } })
}

/** Conta confirmada e vinculada a uma conta Google que não é a dos testes. */
export async function linkOtherGoogleAccount(email: string): Promise<void> {
	const now = new Date()
	await prismaClient().user.updateMany({
		where: { email },
		data: { emailVerifiedAt: now, googleLinkedAt: now, googleSub: 'other-google-account' },
	})
}

/** Conta criada só pelo Google, sem senha nem e-mail confirmado, com outra conta Google. */
export async function makeGoogleOnly(email: string): Promise<void> {
	await prismaClient().user.updateMany({
		where: { email },
		data: {
			passwordHash: null,
			emailVerifiedAt: null,
			googleLinkedAt: new Date(),
			googleSub: 'other-google-account',
		},
	})
}

export async function setRole(email: string, role: 'USER' | 'ADMIN'): Promise<void> {
	await prismaClient().user.updateMany({ where: { email }, data: { role } })
}

/** Uma execução interrompida com o login restrito fecharia o cadastro das seguintes. */
export async function clearLoginRestriction(): Promise<void> {
	await prismaClient().featureFlag.deleteMany({ where: { key: 'login_restricted' } })
}

export async function setFeatureFlag(key: string, value: boolean): Promise<void> {
	await prismaClient().featureFlag.create({ data: { key, value } })
}

export async function findAiLogs(email: string) {
	return prismaClient().aiLog.findMany({ where: { userId: await userIdOf(email) } })
}

/** Consumo de IA já registrado, para testar a cota sem gerar textos. */
export async function spendAiTokens(email: string, tokenCost: number): Promise<void> {
	await prismaClient().aiLog.create({
		data: {
			userId: await userIdOf(email),
			query: 'summarize',
			vendor: 'anthropic',
			model: 'e2e',
			prompt: '',
			response: '',
			tokenCost,
			latencyMs: 1,
		},
	})
}

/** Compra já paga, só para aparecer nas telas: não existe na Stripe simulada. */
export async function createPaidPurchase(userId: string): Promise<void> {
	await prismaClient().purchase.create({
		data: {
			userId,
			productKey: 'storage_10gb',
			units: 10 * 1024,
			unitsDelivered: 10 * 1024,
			amountCents: 1990,
			currency: 'brl',
			status: 'paid',
			paidAt: new Date(),
			checkoutSessionId: `e2e_${userId}`,
		},
	})
}

async function userIdOf(email: string): Promise<string> {
	return (await prismaClient().user.findFirstOrThrow({ where: { email }, select: { id: true } })).id
}

/** A fila é global e o banco é só dos testes: os testes de jobs começam e terminam com ela vazia. */
export async function deleteJobs(): Promise<void> {
	await prismaClient().job.deleteMany({})
}

export async function findTwoFactorState(email: string) {
	return prismaClient().user.findFirst({
		where: { email },
		select: { twoFactorEnabledAt: true, twoFactorSecretEnc: true, twoFactorPendingSecretEnc: true },
	})
}

export async function deleteE2eUsers(): Promise<void> {
	const users = await prismaClient().user.findMany({
		where: { nickname: { startsWith: E2E_NICKNAME_PREFIX } },
		select: { id: true },
	})
	const ids = users.map((user) => user.id)
	if (ids.length === 0) return
	await prismaClient().twoFactorRecoveryCode.deleteMany({ where: { userId: { in: ids } } })
	await prismaClient().activeSession.deleteMany({ where: { userId: { in: ids } } })
	await prismaClient().aiLog.deleteMany({ where: { userId: { in: ids } } })
	await prismaClient().notification.deleteMany({ where: { userId: { in: ids } } })
	await prismaClient().purchase.deleteMany({ where: { userId: { in: ids } } })
	await prismaClient().subscription.deleteMany({ where: { userId: { in: ids } } })
	await prismaClient().contentReport.deleteMany({ where: { reporterId: { in: ids } } })
	await prismaClient().moderationCase.deleteMany({ where: { ownerId: { in: ids } } })
	await prismaClient().auditEvent.deleteMany({
		where: { OR: [{ actorId: { in: ids } }, { targetUserId: { in: ids } }] },
	})
	await prismaClient().user.deleteMany({ where: { id: { in: ids } } })
}

export async function disconnectDb(): Promise<void> {
	await client?.$disconnect()
	client = undefined
}
