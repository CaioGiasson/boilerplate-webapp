import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mergeUploadCorsRule } from '../../scripts/lib/uploadCors.cjs'

const ORIGIN = 'https://app.example.com'

describe('mergeUploadCorsRule', () => {
	it('acrescenta a regra do envio sem tocar nas outras, e repetir não duplica', () => {
		const other = { AllowedOrigins: ['*'], AllowedMethods: ['GET'] }
		const once = mergeUploadCorsRule([other], ORIGIN)

		expect(once).toEqual([
			other,
			{
				AllowedOrigins: [ORIGIN],
				AllowedMethods: ['PUT'],
				AllowedHeaders: ['content-type'],
				MaxAgeSeconds: 3600,
			},
		])
		expect(mergeUploadCorsRule(once, ORIGIN)).toEqual(once)
	})
})

/** O job é um módulo ESM, que o Jest não carrega: roda no Node, com um cliente S3 que só anota os pedidos. */
function runPurge(dryRun: boolean): { deleted: number; failed: number; keys: string[] } {
	const script = `
		import { purgePendingUploads } from './scripts/cron/jobs/retention-purge.mjs'
		const pages = [
			{ Contents: [{ Key: 'pending/preso', LastModified: new Date(1) }, { Key: 'pending/velho', LastModified: new Date(1000) }], IsTruncated: true, NextContinuationToken: 'b' },
			{ Contents: [{ Key: 'pending/novo', LastModified: new Date(3000) }, { Key: 'pending/velho2', LastModified: new Date(1999) }] },
		]
		const keys = []
		const client = {
			send: async ({ constructor, input }) => {
				if (constructor.name === 'DeleteObjectCommand') {
					if (input.Key === 'pending/preso') throw new Error('sem permissão')
					return keys.push(input.Key)
				}
				if (input.Prefix !== 'pending/') throw new Error('prefixo ' + input.Prefix)
				return pages[input.ContinuationToken === 'b' ? 1 : 0]
			},
		}
		const result = await purgePendingUploads(client, 'b', new Date(2000), ${dryRun})
		console.log(JSON.stringify({ ...result, keys }))`
	const args = ['--input-type=module', '--eval', script]
	return JSON.parse(execFileSync(process.execPath, args, { cwd: join(__dirname, '../..'), encoding: 'utf8' }))
}

describe('purgePendingUploads', () => {
	it('apaga só os envios vencidos, em todas as páginas, e segue depois de uma falha; dry-run só conta', () => {
		expect(runPurge(false)).toEqual({ deleted: 2, failed: 1, keys: ['pending/velho', 'pending/velho2'] })
		expect(runPurge(true)).toEqual({ deleted: 3, failed: 0, keys: [] })
	})
})
