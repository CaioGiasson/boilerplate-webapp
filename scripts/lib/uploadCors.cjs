const isUploadRule = (rule, origin) => rule.AllowedMethods?.join() === 'PUT' && rule.AllowedOrigins?.join() === origin

/**
 * Regras de CORS do bucket com a do envio direto. As outras ficam como estão: gravar CORS substitui a lista inteira.
 * @param {import('@aws-sdk/client-s3').CORSRule[]} rules
 * @param {string} origin
 * @returns {import('@aws-sdk/client-s3').CORSRule[]}
 */
function mergeUploadCorsRule(rules, origin) {
	return [
		...rules.filter((rule) => !isUploadRule(rule, origin)),
		{ AllowedOrigins: [origin], AllowedMethods: ['PUT'], AllowedHeaders: ['content-type'], MaxAgeSeconds: 3600 },
	]
}

module.exports = { mergeUploadCorsRule }
