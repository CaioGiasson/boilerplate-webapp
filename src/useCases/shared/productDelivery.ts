import type { Prisma } from '@prisma/client'
import type { ProductDelivery } from '@/constants/products'
import UserRepository from '@/repositories/User.repository'

/**
 * Como entregar (ou recolher, com número negativo) cada tipo de produto. Roda na transação que grava a compra: só banco
 * aqui dentro, e sem lançar quando a pessoa já não tem o que recolher.
 */
export const PRODUCT_DELIVERY: Record<
	ProductDelivery,
	(prisma: Prisma.TransactionClient, userId: string, units: number) => Promise<void>
> = {
	storage: (prisma, userId, megabytes) => new UserRepository(prisma).addExtraStorage(userId, megabytes),
}
