/**
 * Lance no handler para tentar mais tarde **sem gastar tentativa**: o fornecedor pediu para esperar, ou algo de que o
 * job depende ainda não ficou pronto. Não há limite de adiamentos: quem adia decide quando desistir.
 */
export class PostponeJob extends Error {
	constructor(
		readonly delaySeconds: number,
		reason: string
	) {
		super(reason)
		this.name = 'PostponeJob'
	}
}
