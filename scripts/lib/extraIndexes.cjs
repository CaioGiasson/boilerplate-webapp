/**
 * Índices que o `schema.prisma` não sabe declarar no MongoDB: TTL (`expireAfterSeconds`) e parcial
 * (`partialFilterExpression`). `npm run db:ensure-indexes` cria os que faltam. Guia: docs/operators/prisma-indexes.md.
 */

/**
 * @typedef {{ collection: string, name: string, key: Record<string, 1 | -1>, [option: string]: unknown }} ExtraIndex
 */

/** @type {ExtraIndex[]} */
const EXTRA_INDEXES = []

/** O que fazer em cada falha. A mensagem do Mongo fica de fora porque traz o valor repetido, que pode ser pessoal. */
function explainFailure(error, { collection, name }) {
	const message = String(error?.message ?? error)
	if (/Error code (85|86)\b/.test(message))
		return `já existe um índice diferente com essa chave ou esse nome. Veja db.${collection}.getIndexes(), apague o antigo com db.${collection}.dropIndex('${name}') e rode de novo.`
	if (/Error code 11000\b/.test(message))
		return 'a coleção tem valores repetidos, e o índice é único. Corrija os dados e rode de novo.'
	return message
}

/**
 * Cria os índices que faltam. Não apaga nem altera nenhum, e pode rodar várias vezes.
 * @param {{ $runCommandRaw: (command: object) => Promise<any> }} prisma
 * @param {ExtraIndex[]} [indexes]
 * @returns {Promise<{ created: string[], existing: string[], failed: { index: string, reason: string }[] }>}
 */
async function ensureIndexes(prisma, indexes = EXTRA_INDEXES) {
	const result = { created: [], existing: [], failed: [] }
	for (const { collection, ...index } of indexes) {
		const label = `${collection}.${index.name}`
		try {
			// O próprio comando não faz nada quando o índice já existe igual. Não troque por `listIndexes`: o Prisma
			// quebra ao ler a resposta quando um índice parcial usa `$type`.
			const { numIndexesBefore, numIndexesAfter } = await prisma.$runCommandRaw({
				createIndexes: collection,
				indexes: [index],
			})
			result[numIndexesAfter > numIndexesBefore ? 'created' : 'existing'].push(label)
		} catch (error) {
			result.failed.push({ index: label, reason: explainFailure(error, { collection, name: index.name }) })
		}
	}
	return result
}

module.exports = { EXTRA_INDEXES, ensureIndexes }
