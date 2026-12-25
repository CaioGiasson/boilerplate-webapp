import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { ValidationError } from '@/errors'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import { toSubscriptionView, type SubscriptionView } from '@/useCases/shared/subscriptionView'
import type SyncSubscription from '@/useCases/syncSubscription.usecase'

type Input = {
	userId: string
	/** Pergunta à Stripe antes: na volta da página dela, a pessoa não precisa esperar o webhook. */
	refresh?: boolean
}

export default class GetSubscription extends UseCaseMasterPort<Input, SubscriptionView | null> {
	constructor(private readonly syncSubscription: SyncSubscription) {
		super()
	}

	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) throw new ValidationError('User id is required')
	}

	async execute({ userId, refresh }: Input, { prisma }: Injectables): Promise<SubscriptionView | null> {
		const stored = await new SubscriptionRepository(prisma).findByUser(userId)
		if (!stored) return null
		return toSubscriptionView(refresh ? await this.syncSubscription.run({ userId }) : stored)
	}
}
