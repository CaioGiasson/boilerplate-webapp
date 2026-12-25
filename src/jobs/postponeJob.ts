import { JOB_BACKOFF_BASE_SECONDS } from '@/constants/jobs'

/**
 * Lance no handler para tentar mais tarde **sem gastar tentativa**: o fornecedor pediu para esperar, ou algo de que o
 * job depende ainda não ficou pronto. Prazo inválido ou menor que 1 s vira 30 s. Não há limite de adiamentos: quem adia decide quando desistir.
 */
export class PostponeJob extends Error {
	readonly delaySeconds: number

	constructor(delaySeconds: number, reason: string) {
		super(reason)
		this.name = 'PostponeJob'
		// `Retry-After` ausente vira 0, e em formato de data, NaN: sem um mínimo o job giraria sem pausa.
		this.delaySeconds = delaySeconds >= 1 ? delaySeconds : JOB_BACKOFF_BASE_SECONDS
	}
}
