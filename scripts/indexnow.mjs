/**
 * Avisa os buscadores do IndexNow (Bing, Yandex e outros) sobre as páginas do sitemap. Guia: docs/operators/seo.md.
 *
 * Uso: npm run indexnow -- --dry-run | --confirm
 */
import { parseCronArgs, requireDryRunOrConfirm } from './cron/lib/args.mjs'
import { loadRepoEnv, requiredEnv } from './cron/lib/env.mjs'
import { buildIndexNowBody, describeIndexNowStatus, readSitemapUrls } from './lib/indexNow.cjs'

const ENDPOINT = 'https://api.indexnow.org/indexnow'

async function readPublic(url) {
	const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
	if (!response.ok) throw new Error(`${url} respondeu ${response.status}`)
	return response.text()
}

async function main() {
	const flags = parseCronArgs()
	requireDryRunOrConfirm(flags, 'npm run indexnow -- --dry-run')
	loadRepoEnv()

	const baseUrl = new URL(requiredEnv('APP_BASE_URL')).origin
	const key = requiredEnv('INDEXNOW_KEY')
	const body = buildIndexNowBody({
		baseUrl,
		key,
		urls: readSitemapUrls(await readPublic(`${baseUrl}/sitemap.xml`)),
	})
	if (body.urlList.length === 0) throw new Error('o sitemap não tem endereços')
	if ((await readPublic(body.keyLocation)).trim() !== key) {
		throw new Error(`${body.keyLocation} não devolve a chave: reinicie o app com INDEXNOW_KEY`)
	}

	console.log(body.urlList.join('\n'))
	if (flags.dryRun) {
		console.log(`[dry-run] ${body.urlList.length} endereços seriam enviados.`)
		return
	}

	const response = await fetch(ENDPOINT, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json; charset=utf-8' },
		body: JSON.stringify(body),
		signal: AbortSignal.timeout(15_000),
	})
	const result = describeIndexNowStatus(response.status)
	if (!result.ok) throw new Error(result.message)
	console.log(`${body.urlList.length} endereços: ${result.message}.`)
}

main().catch((error) => {
	console.error(`Não foi possível avisar os buscadores: ${error.message}`)
	process.exitCode = 1
})
