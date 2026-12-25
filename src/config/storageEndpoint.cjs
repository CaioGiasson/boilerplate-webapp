/**
 * Endereço do armazenamento de imagens. `SPACES_ENDPOINT` é um host (`nyc3.digitaloceanspaces.com`) ou, no
 * armazenamento local (Compose, `npm run demo`), uma origem `http://`.
 * CommonJS para o app e os scripts usarem o mesmo arquivo (a imagem de produção leva `src/config`).
 */

/**
 * @param {string} endpoint
 * @returns {{ url: string, pathStyle: boolean }} `pathStyle`: a chave vai em `/bucket/chave`, porque o armazenamento
 * local não tem um subdomínio por bucket.
 */
function resolveStorageEndpoint(endpoint) {
	const local = endpoint.startsWith('http://')
	return { url: local ? endpoint.replace(/\/$/, '') : `https://${endpoint}`, pathStyle: local }
}

/**
 * @param {string} bucket
 * @param {string} endpoint
 * @returns {string}
 */
function defaultStoragePublicBaseUrl(bucket, endpoint) {
	const { url, pathStyle } = resolveStorageEndpoint(endpoint)
	return pathStyle ? `${url}/${bucket}` : `https://${bucket}.${endpoint}`
}

/** Onde o navegador grava antes da conferência. O `retention-purge` apaga daqui o que passar de um dia. */
const PENDING_UPLOAD_PREFIX = 'pending/'

module.exports = { resolveStorageEndpoint, defaultStoragePublicBaseUrl, PENDING_UPLOAD_PREFIX }
