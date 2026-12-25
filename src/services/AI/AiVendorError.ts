import type { AiVendorName } from '@/config/env'
import { IntegrationError } from '@/errors'

export type AiVendorFailure = 'unavailable' | 'rejected' | 'refused' | 'empty'

/**
 * Falha de um fornecedor de IA. Não guarda o erro original: a mensagem dele pode repetir trechos do prompt,
 * e a causa de um erro vai para o log.
 */
export class AiVendorError extends IntegrationError {
	constructor(
		readonly vendor: AiVendorName,
		readonly failure: AiVendorFailure,
		readonly status?: number
	) {
		super(`AI provider ${vendor} failed: ${failure}${status ? ` (HTTP ${status})` : ''}`)
		this.name = 'AiVendorError'
	}

	/** Pedido inválido ou recusado por política teria o mesmo destino no próximo fornecedor. */
	get canFallback(): boolean {
		return this.failure === 'unavailable' || this.failure === 'empty'
	}
}
