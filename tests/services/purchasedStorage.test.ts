import type { Prisma } from '@prisma/client'
import { USER_STORAGE_QUOTA_BYTES } from '@/constants/storageQuota'
import FileManager from '@/services/Storage/File.manager'

const OWNER_ID = 'a'.repeat(24)

/** Conta com a cota grátis já cheia. */
function managerFor(extraStorageMb: number, plan: object | null = null) {
	const prisma = {
		user: { findUnique: async () => ({ extraStorageMb }) },
		subscription: { findUnique: async () => plan },
		file: {
			aggregate: async () => ({ _sum: { sizeBytes: USER_STORAGE_QUOTA_BYTES + 1 } }),
			findUnique: async () => null,
			create: async () => ({ id: 'f1' }),
			update: async () => ({}),
			updateMany: async () => ({ count: 1 }),
		},
	}
	const storage = {
		buildPublicUrl: (key: string) => `https://cdn.example.com/${key}`,
		getPresignedPutUrl: async () => 'https://bucket.example.com/x',
		upload: async ({ key }: { key: string }) => ({ key, url: `https://cdn.example.com/${key}` }),
	}
	const processor = {
		process: async () => ({ main: Buffer.from('a'), thumbnail: Buffer.from('b'), mimeType: 'image/webp' }),
	}
	return FileManager.create(prisma as unknown as Prisma.TransactionClient, storage as never, processor as never)
}

it.each([
	[
		'imagem',
		(manager: FileManager) =>
			manager.storeImage({ ownerId: OWNER_ID, buffer: Buffer.from('x') }) as Promise<unknown>,
	],
	[
		'envio direto',
		(manager: FileManager) =>
			manager.requestDirectUpload({ ownerId: OWNER_ID, mimeType: 'application/pdf', sizeBytes: 1 }),
	],
])('espaço comprado e o do plano valem para %s acima da cota grátis', async (_name, send) => {
	await expect(send(managerFor(0))).rejects.toMatchObject({ code: 'STORAGE_QUOTA_EXCEEDED' })
	await expect(send(managerFor(1024))).resolves.toBeDefined()

	const plan = (status: string) => ({ planKey: 'plus', status })
	await expect(send(managerFor(0, plan('past_due')))).resolves.toBeDefined()
	await expect(send(managerFor(0, plan('unpaid')))).rejects.toMatchObject({ code: 'STORAGE_QUOTA_EXCEEDED' })
})
