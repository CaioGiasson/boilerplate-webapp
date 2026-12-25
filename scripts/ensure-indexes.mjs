/**
 * Cria os índices que o Prisma não declara no MongoDB (`scripts/lib/extraIndexes.cjs`).
 *
 * Uso: npm run db:ensure-indexes
 *
 * Roda sozinho depois de `npm run prisma:push`, que apaga os índices TTL por não estarem no schema. Só cria: não apaga
 * nem altera índice, e pode rodar várias vezes. Guia: docs/operators/prisma-indexes.md.
 */
import { config as loadEnv } from 'dotenv'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PrismaClient } from '@prisma/client'
import { EXTRA_INDEXES, ensureIndexes } from './lib/extraIndexes.cjs'

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') })

async function main() {
	if (EXTRA_INDEXES.length === 0) return console.log('Nenhum índice além dos do schema.')

	const prisma = new PrismaClient()
	try {
		const { created, existing, failed } = await ensureIndexes(prisma)
		for (const index of created) console.log(`Criado: ${index}`)
		for (const index of existing) console.log(`Já existia: ${index}`)
		for (const { index, reason } of failed) console.error(`Falhou: ${index}: ${reason}`)
		if (failed.length > 0) process.exitCode = 1
	} finally {
		await prisma.$disconnect()
	}
}

main().catch((error) => {
	console.error(error)
	process.exit(1)
})
