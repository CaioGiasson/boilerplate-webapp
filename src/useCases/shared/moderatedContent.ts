import type { Prisma } from '@prisma/client'
import type { ModeratedContentType } from '@/constants/moderation'
import { isAdminRole } from '@/constants/userRole'
import { ForbiddenError } from '@/errors'
import { FEATURE_FLAGS, isFeatureActive } from '@/managers/FeatureFlag.manager'
import ActiveSessionRepository from '@/repositories/ActiveSession.repository'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import UserRepository from '@/repositories/User.repository'

export type ModeratedContent = {
	/** Dono e nome curto para a tela. `null` se o conteúdo não existe. */
	find(prisma: Prisma.TransactionClient, id: string): Promise<{ ownerId: string; label: string } | null>
	/**
	 * Tira do ar ou devolve, na transação da decisão. Não apague nada: a decisão pode ser revista.
	 * As consultas do app é que escondem o que está removido.
	 */
	setRemoved(prisma: Prisma.TransactionClient, id: string, removedAt: Date | null): Promise<void>
}

export const MODERATED_CONTENT: Record<ModeratedContentType, ModeratedContent> = {
	/** Remover uma conta é banir. */
	account: {
		async find(prisma, id) {
			const user = await new UserRepository(prisma).findByIdIncludingDeleted(id)
			return user && { ownerId: user.id, label: user.nickname }
		},
		async setRemoved(prisma, id, removedAt) {
			const users = new UserRepository(prisma)
			if (removedAt) {
				const user = await users.findByIdIncludingDeleted(id)
				if (isAdminRole(user?.role)) throw new ForbiddenError('Admins cannot be banned', 'ADMIN_NOT_BANNABLE')
				await new ActiveSessionRepository(prisma).deleteAllForUser(id)
				await new SubscriptionRepository(prisma).requestCheck(id)
			}
			await users.setBannedAt(id, removedAt)
		},
	},
}

/** O módulo nasce desligado: `npm run toggle-feature-flag -- moderation_enabled`. */
export async function assertModerationEnabled(): Promise<void> {
	if (!(await isFeatureActive(FEATURE_FLAGS.MODERATION_ENABLED))) {
		throw new ForbiddenError('Moderation is disabled', 'MODERATION_DISABLED')
	}
}
