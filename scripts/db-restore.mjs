/**
 * Restaura um backup do `db:backup` no banco da `DATABASE_URL`. Apaga e recria cada coleção que está no arquivo.
 *
 * Uso: npm run db:restore -- <arquivo>                              (só mostra o que faria)
 *      npm run db:restore -- <arquivo> --confirm=<nome do banco>    (restaura)
 *
 * O nome do banco é a confirmação: evita restaurar por cima do banco errado. Guia: docs/operators/backup.md.
 */
import { config as loadEnv } from 'dotenv'
import { createReadStream, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { describeTarget, runMongoTool } = createRequire(import.meta.url)('./lib/mongoTools.cjs')

loadEnv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../.env') })

async function main() {
	const { values, positionals } = parseArgs({ options: { confirm: { type: 'string' } }, allowPositionals: true })
	const [file] = positionals
	if (!file) throw new Error('Uso: npm run db:restore -- <arquivo> [--confirm=<nome do banco>]')
	if (!existsSync(file)) throw new Error(`Arquivo não encontrado: ${file}`)

	const databaseUrl = process.env.DATABASE_URL ?? ''
	const { hosts, database } = describeTarget(databaseUrl)
	console.log(`Arquivo: ${resolve(file)}\nDestino: banco "${database}" em ${hosts}`)

	if (values.confirm !== database) {
		console.log(
			'\nNada foi alterado. Pare o app antes de restaurar. As coleções do arquivo substituem as do destino, e o que há nelas hoje é perdido.'
		)
		console.log(`Para restaurar, repita com --confirm=${database}`)
		process.exitCode = values.confirm === undefined ? 0 : 1
		return
	}

	await runMongoTool('mongorestore', {
		databaseUrl,
		// O backup pode ter vindo de um banco com outro nome.
		args: [
			'--archive',
			'--gzip',
			'--drop',
			'--stopOnError',
			'--nsFrom=$db$.$collection$',
			`--nsTo=${database}.$collection$`,
		],
		input: createReadStream(file),
	})
	console.log('Backup restaurado. Antes de abrir o app, siga "Depois de restaurar" em docs/operators/backup.md.')
}

main().catch((error) => {
	console.error(error.message)
	process.exit(1)
})
