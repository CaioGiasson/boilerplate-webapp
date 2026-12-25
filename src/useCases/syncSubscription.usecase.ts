import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ConcurrentWriteError, NotFoundError, ValidationError } from '@/errors'
import { isActiveSubscription, isPlanKey } from '@/constants/plans'
import { messagesByLocale } from '@/constants/texts'
import SubscriptionRepository, {
	type SubscriptionRecord,
	type SubscriptionState,
} from '@/repositories/Subscription.repository'
import UserRepository, { type UserEntity } from '@/repositories/User.repository'
import { getSubscriptionsService } from '@/services/Billing/StripeSubscriptions.service'
import type { SubscriptionsPort } from '@/services/Billing/subscriptions.port'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { sendBillingNotices } from '@/useCases/shared/billingNotices'
import type { PurchaseNotice } from '@/utils/emailMessages'
import { runExternalCallThenTransaction } from '@/utils/workUnitPhases'

const MAX_ATTEMPTS = 3

type Input = { userId: string }

/**
 * Traz para o banco o que a Stripe diz agora sobre a assinatura da pessoa. Webhook, volta da pessoa e tarefa periódica
 * passam por aqui: repetir ou chegar fora de ordem dá no mesmo. Conta apagada ou banida perde a renovação.
 */
export default class SyncSubscription extends UseCaseMasterPort<Input, SubscriptionRecord> {
	constructor(
		private readonly createNotification: CreateNotification,
		private readonly subscriptions: SubscriptionsPort = getSubscriptionsService(),
		private readonly emailService: EmailPort = getEmailService()
	) {
		super()
	}

	/** A leitura da Stripe fica fora da transação que grava (ADR-007). */
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
	}

	async execute({ userId }: Input, { prisma }: Injectables): Promise<SubscriptionRecord> {
		for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
			// Nesta ordem: o que a Stripe responde é sempre mais novo que a versão lida.
			const subscription = await new SubscriptionRepository(prisma).findByUser(userId)
			const user = await new UserRepository(prisma).findByIdIncludingDeleted(userId)
			if (!subscription || !user) throw new NotFoundError('Subscription not found')

			const result = await runExternalCallThenTransaction({
				externalCall: async () => {
					if (user.deletedAt || user.bannedAt) await this.subscriptions.stopRenewals(subscription.customerId)
					return this.subscriptions.read(subscription.customerId)
				},
				transactionPhase: (injectables, state) => this.save(injectables, user, subscription, state),
			})
			if (result) return result
		}
		throw new ConcurrentWriteError()
	}

	private async save(
		injectables: Injectables,
		user: UserEntity,
		before: SubscriptionRecord,
		state: SubscriptionState
	): Promise<SubscriptionRecord | null> {
		const saved = await new SubscriptionRepository(injectables.prisma).saveState(before.id, before.version, state)
		if (!saved) return null

		const after = { ...before, ...state, version: before.version + 1 }
		const notice = noticeOf(before, after)
		// Quem encerrou perde o plano na Stripe também: o nome vem de antes.
		const planKey = after.planKey ?? before.planKey ?? ''
		const isOffline = Boolean(user.deletedAt || user.bannedAt)
		if (notice && isPlanKey(planKey) && !(isOffline && notice === 'subscriptionStarted')) {
			sendBillingNotices(
				injectables,
				{ createNotification: this.createNotification, emailService: this.emailService },
				[
					{
						user,
						notice,
						path: '/store',
						// Sem valor: quem assinou antes de uma mudança de preço paga o antigo.
						details: (locale) => ({
							product: messagesByLocale[locale].billing.plans[planKey].name,
							amount: '',
						}),
					},
				]
			)
		}
		return after
	}
}

function noticeOf(before: SubscriptionRecord, after: SubscriptionRecord): PurchaseNotice | null {
	if (after.status === before.status) return null
	if (after.status === 'past_due') return 'subscriptionPaymentFailed'
	const [was, is] = [isActiveSubscription(before.status), isActiveSubscription(after.status)]
	if (was === is) return null
	return is ? 'subscriptionStarted' : 'subscriptionEnded'
}
