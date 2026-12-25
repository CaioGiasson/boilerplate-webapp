/** Validade da URL de envio. Conta só para começar: envio já iniciado termina depois dela. */
export const DIRECT_UPLOAD_URL_TTL_SECONDS = 15 * 60

/** Prazo para enviar e confirmar. Até lá, o tamanho anunciado fica reservado na cota da pessoa. */
export const DIRECT_UPLOAD_RESERVATION_MS = 60 * 60 * 1000

/** Quantos bytes do começo do arquivo bastam para `matches`. */
export const DIRECT_UPLOAD_SIGNATURE_BYTES = 16

type DirectUploadType = {
	extension: string
	maxBytes: number
	/** O navegador diz o tipo pela extensão do arquivo; aqui se confere pelo conteúdo. */
	matches: (start: Buffer) => boolean
}

const MEGABYTE = 1024 * 1024

/**
 * Tipos aceitos no envio direto. Imagem fica de fora: ela passa pelo servidor, que tira os metadados (como o local da
 * foto) e gera o thumbnail.
 */
export const DIRECT_UPLOAD_TYPES: Record<string, DirectUploadType> = {
	'application/pdf': {
		extension: 'pdf',
		maxBytes: 50 * MEGABYTE,
		matches: (start) => start.toString('latin1', 0, 5) === '%PDF-',
	},
	'video/mp4': {
		extension: 'mp4',
		maxBytes: 200 * MEGABYTE,
		// `ftyp` sozinho também é HEIC, AVIF e MOV: a marca que vem depois diz qual é.
		matches: (start) => /^ftyp(iso[m2-9]|mp4[12]|avc1|M4V |MSNV|dash)$/.test(start.toString('latin1', 4, 12)),
	},
}
