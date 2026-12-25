/** Regras do `npm run indexnow`. Protocolo: https://www.indexnow.org/documentation */

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" }

/**
 * @param {string} xml
 * @returns {string[]}
 */
function readSitemapUrls(xml) {
	return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(([, url]) =>
		url.replace(/&(?:amp|lt|gt|quot|apos);/g, (entity) => ENTITIES[entity])
	)
}

/**
 * @param {{ baseUrl: string, key: string, urls: string[] }} options
 */
function buildIndexNowBody({ baseUrl, key, urls }) {
	const { origin, host } = new URL(baseUrl)
	const foreign = urls.find((url) => new URL(url).origin !== origin)
	if (foreign) throw new Error(`o sitemap lista um endereço fora de ${origin}: ${foreign}`)
	return { host, key, keyLocation: `${origin}/${key}.txt`, urlList: urls }
}

/**
 * @param {number} status
 * @returns {{ ok: boolean, message: string }}
 */
function describeIndexNowStatus(status) {
	const messages = {
		200: 'recebido',
		202: 'recebido; o buscador ainda vai conferir a chave',
		400: 'pedido recusado por formato inválido',
		403: 'chave recusada: confira se o arquivo dela abre no endereço público',
		422: 'os endereços não são deste domínio, ou a chave não segue o formato',
		429: 'envios demais: espere antes de tentar de novo',
	}
	return { ok: status === 200 || status === 202, message: messages[status] ?? `resposta inesperada (${status})` }
}

module.exports = { readSitemapUrls, buildIndexNowBody, describeIndexNowStatus }
