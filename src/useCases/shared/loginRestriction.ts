import type { Prisma } from '@prisma/client'
import { isAdminRole } from '@/constants/userRole'
import { ForbiddenError } from '@/errors'
import FeatureFlagRepository from '@/repositories/FeatureFlag.repository'
import type { UserEntity } from '@/repositories/User.repository'
import { signAppealToken } from '@/utils/appealToken'
import { jsonValueToBoolean } from '@/utils/jsonValueToBoolean'

/** Igual à de `scripts/lib/loginAccess.mjs`, que grava o valor. */
export const LOGIN_RESTRICTED_FLAG = 'login_restricted'

/** Lido direto do banco, sem o cache das flags: ligar e desligar valem na hora. */
export async function isLoginRestricted(prisma: Prisma.TransactionClient): Promise<boolean> {
	return jsonValueToBoolean(await new FeatureFlagRepository(prisma).findLatestValue(LOGIN_RESTRICTED_FLAG))
}

/** Conta banida nunca entra. Com o login restrito, só entram admins e quem `npm run user-allow` liberou. `null` é quem ainda não tem conta. */
export async function canSignIn(user: UserEntity | null, prisma: Prisma.TransactionClient): Promise<boolean> {
	if (user?.bannedAt) return false
	if (user && (user.loginAllowedAt || isAdminRole(user.role))) return true
	return !(await isLoginRestricted(prisma))
}

/** Chame depois de provar a identidade: a resposta diz se a conta está na lista. */
export async function assertCanSignIn(user: UserEntity | null, prisma: Prisma.TransactionClient): Promise<void> {
	if (user?.bannedAt) {
		const appealToken = await signAppealToken('account', user.id)
		throw new ForbiddenError('This account was banned', 'ACCOUNT_BANNED', { appealToken })
	}
	if (!(await canSignIn(user, prisma))) {
		throw new ForbiddenError('Sign-in is limited to approved people', 'LOGIN_RESTRICTED')
	}
}
