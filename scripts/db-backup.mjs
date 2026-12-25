/**
 * Backup do banco da `DATABASE_URL`, compactado, em `backups/` (fora do Git). Só lê o banco.
 *
 * Uso: npm run db:backup
 *      npm run db:backup -- --out=/caminho/arquivo.archive.gz
 *
 * O arquivo tem dados pessoais e não é cifrado. Guia: docs/operators/backup.md.
 */
import { config as loadEnv } from 'dotenv'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PrismaClient } from '@prisma/client'

const { describeTarget, runMongoTool } = createRequire(import.meta.url)('./lib/mongoTools.cjs')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
loadEnv({ path: resolve(ROOT, '.env') })

/** O `mongodump` de um banco que não existe termina bem, com um arquivo vazio. */
async function assertHasCollections(databaseUrl, database) {
	const prisma = new PrismaClient({ datasourceUrl: databaseUrl })
	try {
		const { cursor } = await prisma.$runCommandRaw({ listCollections: 1, nameOnly: true })
		if (cursor.firstBatch.length === 0)
			throw new Error(`O banco "${database}" está vazio. Confira o nome na DATABASE_URL.`)
	} finally {
		await prisma.$disconnect()
	}
}

async function main() {
	const { values } = parseArgs({ options: { out: { type: 'string' } } })
	const databaseUrl = process.env.DATABASE_URL ?? ''
	const { hosts, database } = describeTarget(databaseUrl)

	const stamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-')
	const file = resolve(values.out ?? resolve(ROOT, 'backups', `${database}-${stamp}.archive.gz`))
	if (existsSync(file)) throw new Error(`Já existe: ${file}. Escolha outro nome.`)
	await assertHasCollections(databaseUrl, database)
	mkdirSync(dirname(file), { recursive: true })

	console.log(`Copiando o banco "${database}" de ${hosts}...`)
	// Só vira o arquivo final se o dump terminar: um backup pela metade não pode parecer bom.
	const partial = `${file}.partial`
	try {
		await runMongoTool('mongodump', {
			databaseUrl,
			args: [`--db=${database}`, '--archive', '--gzip'],
			output: createWriteStream(partial, { mode: 0o600 }),
		})
		renameSync(partial, file)
	} finally {
		rmSync(partial, { force: true })
	}
	console.log(`Backup pronto: ${file} (${Math.ceil(statSync(file).size / 1024)} KB)`)
}

main().catch((error) => {
	console.error(error.message)
	process.exit(1)
})
