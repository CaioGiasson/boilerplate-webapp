/**
 * Libera no bucket o envio direto do navegador (CORS). Mantém as outras regras. Guia: docs/operators/direct-upload.md.
 *
 * Uso: npm run spaces:cors -- --dry-run | --confirm
 */
import { GetBucketCorsCommand, PutBucketCorsCommand } from '@aws-sdk/client-s3'
import { parseCronArgs, requireDryRunOrConfirm } from './cron/lib/args.mjs'
import { loadRepoEnv, requiredEnv } from './cron/lib/env.mjs'
import { mergeUploadCorsRule } from './lib/uploadCors.cjs'
import { createS3Client } from './lib/s3Client.mjs'

async function currentRules(client, bucket) {
	try {
		return (await client.send(new GetBucketCorsCommand({ Bucket: bucket }))).CORSRules ?? []
	} catch (error) {
		if (error.name === 'NoSuchCORSConfiguration') return []
		throw error
	}
}

async function main() {
	const flags = parseCronArgs()
	requireDryRunOrConfirm(flags, 'npm run spaces:cors -- --dry-run')
	loadRepoEnv()

	const origin = new URL(requiredEnv('APP_BASE_URL')).origin
	const bucket = requiredEnv('SPACES_BUCKET')
	const client = createS3Client({
		endpoint: requiredEnv('SPACES_ENDPOINT'),
		accessKeyId: requiredEnv('SPACES_ACCESS_KEY_ID'),
		secretAccessKey: requiredEnv('SPACES_SECRET_ACCESS_KEY'),
	})

	const rules = mergeUploadCorsRule(await currentRules(client, bucket), origin)
	console.log(JSON.stringify(rules, null, 2))
	if (flags.dryRun) {
		console.log(`[dry-run] o bucket "${bucket}" ficaria com as regras acima.`)
		return
	}

	await client.send(new PutBucketCorsCommand({ Bucket: bucket, CORSConfiguration: { CORSRules: rules } }))
	console.log(`Envio direto liberado no bucket "${bucket}" para ${origin}.`)
}

main().catch((error) => {
	console.error(`Não foi possível configurar o CORS: ${error.name} ${error.message}`)
	process.exitCode = 1
})
