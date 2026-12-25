import {
	NO_SUBSCRIPTION,
	type SubscriptionRecord,
	type SubscriptionState,
} from '@/repositories/Subscription.repository'
import { PaymentNotFoundError } from '@/services/Billing/billing.port'
import type { SubscriptionsPort } from '@/services/Billing/subscriptions.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import GetSubscription from '@/useCases/getSubscription.usecase'
import OpenBillingPortal from '@/useCases/openBillingPortal.usecase'
import ProcessBillingWebhook from '@/useCases/processBillingWebhook.usecase'
import StartSubscription from '@/useCases/startSubscription.usecase'
import SweepBilling from '@/useCases/sweepBilling.usecase'
import type SyncPurchase from '@/useCases/syncPurchase.usecase'
import SyncSubscription from '@/useCases/syncSubscription.usecase'
import { buildUser } from '../factories'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const USER_ID = 'b'.repeat(24)
const NOW = new Date()
const LATER = new Date(Date.now() + 86_400_000)

const createNotification = { run: jest.fn() }
const emailService = { send: jest.fn(), healthcheck: jest.fn() }

const active: SubscriptionState = {
	planKey: 'plus',
	interval: 'month',
	status: 'active',
	currentPeriodEnd: LATER,
	endsAt: null,
}

const rowOf = (overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord => ({
	...NO_SUBSCRIPTION,
	id: 's1',
	userId: USER_ID,
	customerId: 'cus_1',
	version: 0,
	createdAt: NOW,
	...overrides,
})

/** Banco falso com uma assinatura; a gravação só passa com a versão certa, como no Mongo. */
function setup({ row = rowOf() as SubscriptionRecord | null, remote = active, user = {} } = {}) {
	const state = { row, remote }
	const person = buildUser({ id: USER_ID, emailVerifiedAt: NOW, ...user })
	const updateMany = jest.fn(
		async ({ where, data }: { where: { version?: number }; data: Partial<SubscriptionRecord> }) => {
			if (!state.row || (where.version ?? state.row.version) !== state.row.version) return { count: 0 }
			state.row = { ...state.row, ...data }
			return { count: 1 }
		}
	)
	const upsert = jest.fn(async ({ update }: { create: object; update: object }) => update)
	mockPrismaRuntime({
		user: { findFirst: async () => person, findUnique: async () => person },
		purchase: { findMany: async () => [] },
		subscription: {
			findUnique: async () => state.row && { ...state.row },
			findFirst: async ({ where }: { where: { customerId: string } }) =>
				state.row?.customerId === where.customerId ? { userId: USER_ID } : null,
			findMany: async () => (state.row ? [{ userId: USER_ID }] : []),
			updateMany,
			upsert,
		},
	})
	const stripe = {
		isEnabled: jest.fn(() => true),
		createCustomer: jest.fn(async () => 'cus_2'),
		read: jest.fn(async () => state.remote),
		stopRenewals: jest.fn(async () => {
			state.remote = { ...state.remote, endsAt: state.remote.currentPeriodEnd }
		}),
		openCheckout: jest.fn(async () => 'https://stripe.test/new'),
		openPortal: jest.fn(async () => 'https://stripe.test/portal'),
	} satisfies Record<keyof SubscriptionsPort, jest.Mock>
	const sync = new SyncSubscription(
		createNotification as unknown as CreateNotification,
		stripe,
		emailService as never
	)
	return { state, person, stripe, sync, upsert, updateMany }
}

const titles = () => createNotification.run.mock.calls.map(([input]) => input.title)

beforeEach(() => {
	createNotification.run.mockReset().mockResolvedValue({})
	emailService.send.mockReset().mockResolvedValue(undefined)
})

describe('conferir a assinatura', () => {
	it('avisa uma vez em cada mudança: ativa, recusada e encerrada', async () => {
		const { state, sync } = setup()
		const stepTo = async (status: string) => {
			state.remote = { ...active, status }
			await sync.run({ userId: USER_ID })
			await sync.run({ userId: USER_ID })
		}
		for (const status of ['incomplete', 'active', 'past_due', 'active', 'past_due', 'unpaid', 'canceled']) {
			await stepTo(status)
		}
		expect(titles()).toEqual([
			'Subscription active',
			'Subscription payment declined',
			'Subscription payment declined',
			'Plan inactive',
		])
		expect(emailService.send).toHaveBeenCalledTimes(4)
	})

	it.each([{ bannedAt: NOW }, { deletedAt: NOW }])('para a renovação de conta fora do ar: %p', async (user) => {
		const { state, stripe, sync } = setup({ user })
		await sync.run({ userId: USER_ID })
		expect(stripe.stopRenewals).toHaveBeenCalledWith('cus_1')
		expect(state.row).toMatchObject({ status: 'active', endsAt: LATER })
		expect(titles()).toEqual([])
	})

	it('não toca na renovação de quem está no ar', async () => {
		const { stripe, sync } = setup()
		await sync.run({ userId: USER_ID })
		expect(stripe.stopRenewals).not.toHaveBeenCalled()
	})

	it('conta apagada durante a conferência: ela perde a gravação e para a renovação', async () => {
		const { person, stripe, sync, state } = setup()
		stripe.read.mockImplementationOnce(async () => {
			person.deletedAt = NOW
			// O que `requestCheck` faz na transação da exclusão.
			state.row!.version += 1
			return active
		})
		await sync.run({ userId: USER_ID })
		expect(stripe.stopRenewals).toHaveBeenCalledTimes(1)
		expect(state.row).toMatchObject({ endsAt: LATER })
	})

	it('quem leu a Stripe antes de outra gravação lê de novo', async () => {
		const { state, stripe, sync } = setup()
		stripe.read.mockImplementationOnce(async () => {
			state.row = rowOf({ version: 1 })
			return { ...active, status: 'past_due' }
		})
		await sync.run({ userId: USER_ID })
		expect(stripe.read).toHaveBeenCalledTimes(2)
		expect(state.row).toMatchObject({ status: 'active', version: 2 })
	})
})

describe('assinar', () => {
	const start = ({ sync, stripe }: ReturnType<typeof setup>, planKey = 'pro') =>
		new StartSubscription(sync, stripe).run({ userId: USER_ID, planKey, interval: 'year', locale: 'es' })

	it('primeira vez: cria o cliente e o grava antes de abrir a página', async () => {
		const context = setup({ row: null })
		context.stripe.openCheckout.mockRejectedValueOnce(new Error('fora do ar'))
		await expect(start(context)).rejects.toThrow('fora do ar')
		expect(context.upsert).toHaveBeenCalledWith(
			expect.objectContaining({ create: expect.objectContaining({ customerId: 'cus_2' }) })
		)
		await expect(start(context)).resolves.toEqual({ checkoutUrl: 'https://stripe.test/new' })
		expect(context.stripe.openCheckout).toHaveBeenLastCalledWith(
			expect.objectContaining({
				customerId: 'cus_2',
				planKey: 'pro',
				interval: 'year',
				successUrl: expect.stringMatching(/\/es\/store\?subscription=started$/),
			})
		)
	})

	it.each(['active', 'past_due', 'unpaid', 'paused'])('recusa com uma assinatura em %s', async (status) => {
		const context = setup({ remote: { ...active, status } })
		await expect(start(context)).rejects.toMatchObject({ code: 'ALREADY_SUBSCRIBED', statusCode: 409 })
		expect(context.stripe.openCheckout).not.toHaveBeenCalled()
	})

	it('depois de encerrada, assina de novo com o mesmo cliente', async () => {
		const context = setup({ remote: { ...active, status: 'canceled' } })
		await start(context)
		expect(context.stripe.createCustomer).not.toHaveBeenCalled()
		expect(context.stripe.openCheckout).toHaveBeenCalledWith(expect.objectContaining({ customerId: 'cus_1' }))
	})

	it('cliente que a Stripe perdeu é trocado, e o estado antigo sai junto', async () => {
		const context = setup({ row: rowOf(active) })
		context.stripe.read.mockRejectedValue(new PaymentNotFoundError())
		await start(context)
		expect(context.stripe.createCustomer).toHaveBeenCalledWith(expect.objectContaining({ previousId: 'cus_1' }))
		expect(context.upsert).toHaveBeenLastCalledWith(
			expect.objectContaining({ update: expect.objectContaining({ customerId: 'cus_2', status: null }) })
		)
	})

	it('recusa plano desconhecido e loja desligada', async () => {
		await expect(start(setup(), 'constructor')).rejects.toMatchObject({ statusCode: 400 })
		const off = setup()
		off.stripe.isEnabled.mockReturnValue(false)
		await expect(start(off)).rejects.toMatchObject({ statusCode: 404 })
	})
})

it('portal só para quem já passou pela assinatura', async () => {
	const open = ({ stripe }: ReturnType<typeof setup>) =>
		new OpenBillingPortal(stripe).run({ userId: USER_ID, locale: 'pt' })
	await expect(open(setup({ row: null }))).rejects.toMatchObject({ statusCode: 404 })
	await expect(open(setup())).resolves.toEqual({ portalUrl: 'https://stripe.test/portal' })
})

it('a leitura só pergunta à Stripe quando pedem, e não mostra o cliente dela', async () => {
	const { stripe, sync } = setup()
	const get = (refresh?: boolean) => new GetSubscription(sync).run({ userId: USER_ID, refresh })
	await expect(get()).resolves.toMatchObject({ status: null, open: false })
	expect(stripe.read).not.toHaveBeenCalled()
	const view = await get(true)
	expect(view).toMatchObject({ planKey: 'plus', active: true, open: true, currentPeriodEnd: LATER.toISOString() })
	expect(JSON.stringify(view)).not.toContain('cus_')
})

it('webhook de assinatura acha a pessoa pelo cliente e ignora cliente de outro sistema', async () => {
	const { state, stripe, sync } = setup()
	const billing = {
		isEnabled: () => true,
		parseWebhook: jest.fn(async () => ({
			id: 'evt',
			type: 'customer.subscription.updated',
			purchaseId: null,
			paymentIntentId: null,
			subscriberId: 'cus_9',
		})),
	}
	const receive = () =>
		new ProcessBillingWebhook({} as SyncPurchase, sync, billing as never).run({ rawBody: '{}', signature: 'v1' })
	await receive()
	expect(stripe.read).not.toHaveBeenCalled()
	state.row!.customerId = 'cus_9'
	await receive()
	expect(state.row).toMatchObject({ status: 'active' })
})

it('a tarefa periódica confere as assinaturas, e a que falha volta em uma hora', async () => {
	const { state, stripe, sync, updateMany } = setup()
	const sweep = () => new SweepBilling({} as SyncPurchase, sync).run()
	await expect(sweep()).resolves.toEqual({ checked: 1, failed: 0 })
	expect(state.row).toMatchObject({ status: 'active' })

	stripe.read.mockRejectedValue(new Error('fora do ar'))
	await expect(sweep()).resolves.toEqual({ checked: 0, failed: 1 })
	const { checkedAt } = updateMany.mock.lastCall![0].data as { checkedAt: Date }
	const hoursUntilRetry = 24 - (Date.now() - checkedAt.getTime()) / 3_600_000
	expect(hoursUntilRetry).toBeCloseTo(1, 1)
})
