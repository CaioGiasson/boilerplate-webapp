/**
 * Migração de dados que o `prisma db push` não faz: no MongoDB ele cria coleções e índices, mas não muda documentos.
 * O deploy a roda em toda atualização; sem nada a migrar, não escreve. Guia: docs/operators/db-migrate.md
 *
 * Uso:
 *   npm run db:migrate -- --dry-run
 *   npm run db:migrate -- --online --confirm   # app no ar: só preenche; sai com 3 se algo exige o app parado
 *   npm run db:migrate -- --confirm            # app PARADO: tudo, inclusive renomear e apagar
 */
import { createRequire } from 'node:module'
import { PrismaClient } from '@prisma/client'
import { loadRepoEnv } from './cron/lib/env.mjs'

const require = createRequire(import.meta.url)
const { migrateOnline, migrateStopped } = require('./lib/dbMigration.cjs')

/** Lido por deploy/vm/database.sh. */
const EXIT_NEEDS_STOPPED_APP = 3

const args = new Set(process.argv.slice(2))
const unknown = [...args].filter((arg) => !['--dry-run', '--confirm', '--online'].includes(arg))
const dryRun = args.has('--dry-run')
const online = args.has('--online')

if (unknown.length > 0 || dryRun === args.has('--confirm')) {
	console.error('Uso: npm run db:migrate -- --dry-run | --confirm [--online]')
	process.exit(1)
}

loadRepoEnv()
const prisma = new PrismaClient()

try {
	const options = {
		runCommand: (command) => prisma.$runCommandRaw(command),
		dryRun,
		log: (message) => console.log(`${dryRun ? '[dry-run] ' : ''}${message}`),
	}
	const breaking = online ? await migrateOnline(options) : []
	if (!online) await migrateStopped(options)

	if (breaking.length > 0) {
		console.error('Estas mudanças renomeiam ou apagam dados e exigem o app parado. Nada foi escrito.')
		for (const change of breaking) console.error(`- ${change}`)
		process.exitCode = EXIT_NEEDS_STOPPED_APP
	} else {
		console.log(dryRun ? 'Simulação concluída; nada foi escrito.' : 'Banco em dia.')
	}
} catch (error) {
	console.error(
		`Falha na migração do banco. ${online ? 'Corrija' : 'Mantenha o app parado, corrija'} e rode de novo.`
	)
	console.error(error)
	process.exitCode = 1
} finally {
	await prisma.$disconnect()
}
