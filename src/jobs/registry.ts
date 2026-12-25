import { getDependencies } from '@/container/dependencies'
import { getBillingService } from '@/services/Billing/Stripe.service'
import { getEmailService } from '@/services/Email/Email.service'
import type { PeriodicJobs } from '@/jobs/periodic'
import type { JobHandlers } from '@/jobs/processNextJob'
import type { JobType } from '@/jobs/types'

/** Execuções simultâneas por tipo, **em cada instância**. Fora daqui vale 1. Um tipo no limite não segura os outros. */
export const JOB_LIMITS: Partial<Record<JobType, number>> = {}

/**
 * Handlers por tipo de job. Quem registra aqui decide o que o worker sabe fazer.
 * O handler recebe só o payload (e o contexto): dependências vêm dos `get...Service()` (singletons).
 * Deve ser **idempotente o bastante** para rodar de novo (entrega at-least-once).
 */
export function buildJobHandlers(): JobHandlers {
	return {
		'email.send': async (payload) => {
			// Falha do provedor lança: o worker faz retry com backoff.
			await getEmailService().send(payload)
		},
	}
}

/** Tarefas que se repetem. Guia: docs/operators/jobs.md. */
export function buildPeriodicJobs(): PeriodicJobs {
	if (!getBillingService().isEnabled()) return {}
	return {
		'billing.sweep': {
			everySeconds: 15 * 60,
			run: async () => {
				await getDependencies().sweepPurchasesUseCase.run()
			},
		},
	}
}
