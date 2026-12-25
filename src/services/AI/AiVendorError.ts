import type { AiVendorName } from '@/config/env'
import { IntegrationError } from '@/errors'

/** `interrupted`: caiu com a resposta pela metade. `cancelled`: quem pediu foi embora. */
export type AiVendorFailure = 'unavailable' | 'rejected' | 'refused' | 'empty' | 'interrupted' | 'cancelled'

type AiVendorErrorDetails = {
	model: string
	status?: number
	/** Recusa, resposta vazia e resposta pela metade também são cobradas. */
	tokenCost?: number
}

/**
 * Falha de um fornecedor de IA. Não guarda o erro original: a mensagem dele pode repetir trechos da conversa,
 * e a causa de um erro vai para o log.
 */
export class AiVendorError extends IntegrationError {
	readonly model: string
	readonly status?: number
	readonly tokenCost?: number

	constructor(
		readonly vendor: AiVendorName,
		readonly failure: AiVendorFailure,
		details: AiVendorErrorDetails
	) {
		// Vai para o cliente da API: fornecedor e status ficam só no log.
		super(`AI request failed: ${failure}`)
		this.name = 'AiVendorError'
		this.model = details.model
		this.status = details.status
		this.tokenCost = details.tokenCost
	}

	/**
	 * Pedido inválido ou recusado por política teria o mesmo destino no próximo fornecedor; resposta pela metade
	 * recomeçaria do zero na frente da pessoa.
	 */
	get canFallback(): boolean {
		return this.failure === 'unavailable' || this.failure === 'empty'
	}
}
