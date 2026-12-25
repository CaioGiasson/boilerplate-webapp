import type { Prisma } from '@prisma/client'
import { storageQuotaBytes } from '@/constants/storageQuota'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import UserRepository from '@/repositories/User.repository'

/** Cota padrão, mais o espaço comprado, mais o do plano. */
export async function findStorageQuotaBytes(prisma: Prisma.TransactionClient, userId: string): Promise<number> {
	const extraMb = await new UserRepository(prisma).findExtraStorageMb(userId)
	const plan = await new SubscriptionRepository(prisma).findActivePlan(userId)
	return storageQuotaBytes(extraMb + (plan?.storageMb ?? 0))
}
