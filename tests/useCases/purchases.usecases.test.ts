import { PRODUCTS } from '@/constants/products'
import type { PurchaseRecord } from '@/repositories/Purchase.repository'
import { PaymentNotFoundError, type BillingPort, type PaymentState } from '@/services/Billing/billing.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import ProcessBillingWebhook from '@/useCases/processBillingWebhook.usecase'
import RefreshPurchase from '@/useCases/refreshPurchase.usecase'
import RefundPurchase from '@/useCases/refundPurchase.usecase'
import StartCheckout from '@/useCases/startCheckout.usecase'
import SweepBilling from '@/useCases/sweepBilling.usecase'
import SyncPurchase from '@/useCases/syncPurchase.usecase'
import type SyncSubscription from '@/useCases/syncSubscription.usecase'
import { formatMoney } from '@/utils/money'
import { buildUser } from '../factories'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const BUYER_ID = 'b'.repeat(24)
const ADMIN_ID = 'a'.repeat(24)
const PURCHASE_ID = 'd'.repeat(24)
const { units, amountCents } = PRODUCTS.storage_10gb
const NOW = new Date()

type Row = Record<string, unknown>

const createNotification = { run: jest.fn() }
const emailService = { send: jest.fn(), healthcheck: jest.fn() }

const paid: PaymentState = {
	status: 'paid',
	checkoutUrl: null,
	paymentIntentId: 'pi_1',
	refundedCents: 0,
	disputeStatus: null,
}

const purchaseRow = (overrides: Partial<PurchaseRecord> = {}): PurchaseRecord => ({
	id: PURCHASE_ID,
	userId: BUYER_ID,
	productKey: 'storage_10gb',
	units,
	amountCents,
	currency: 'brl',
	status: 'pending',
	refundedCents: 0,
	disputeStatus: null,
	unitsDelivered: 0,
	checkoutSessionId: 'cs_1',
	paymentIntentId: null,
	version: 0,
	checkedAt: NOW,
	paidAt: null,
	createdAt: NOW,
	...overrides,
})

/** Banco falso com uma compra; a gravação só passa com a versão certa, como no Mongo. */
function setup({ purchase = purchaseRow() as PurchaseRecord | null, payment = paid, buyer = {} } = {}) {
	const state = { purchase, extraStorageMb: 0, payment }
	const audit: Row[] = []
	const users = [
		buildUser({ id: ADMIN_ID, role: 'ADMIN', emailVerifiedAt: NOW }),
		buildUser({ id: BUYER_ID, emailVerifiedAt: NOW, ...buyer }),
	]
	const findUser = async ({ where }: { where: object }) => {
		const user = users.find(({ id }) => JSON.stringify(where).includes(id))
		return user ? { ...user, extraStorageMb: state.extraStorageMb } : null
	}
	const create = jest.fn(async ({ data }: { data: Row }) => data)
	mockPrismaRuntime({
		user: {
			findFirst: findUser,
			findUnique: findUser,
			findMany: async () => users.filter(({ role }) => role === 'ADMIN'),
			updateMany: async ({ data }: { data: { extraStorageMb: number } }) => Object.assign(state, data),
		},
		subscription: { findMany: async () => [] },
		purchase: {
			create,
			findUnique: async () => state.purchase && { ...state.purchase },
			findFirst: async () => state.purchase && { ...state.purchase },
			findMany: async () => (state.purchase ? [{ id: state.purchase.id }] : []),
			updateMany: async ({ where, data }: { where: { version?: number }; data: Partial<PurchaseRecord> }) => {
				if (!state.purchase || (where.version ?? state.purchase.version) !== state.purchase.version) {
					return { count: 0 }
				}
				state.purchase = { ...state.purchase, ...data }
				return { count: 1 }
			},
		},
		auditEvent: { create: async ({ data }: { data: Row }) => audit.push(data) },
	})
	const billing = {
		isEnabled: jest.fn(() => true),
		createCheckout: jest.fn(async () => ({ id: 'cs_2', url: 'https://stripe.test/2' })),
		readPayment: jest.fn(async () => state.payment),
		refund: jest.fn(async (input: { amountCents: number }) => {
			state.payment = { ...state.payment, refundedCents: state.payment.refundedCents + input.amountCents }
		}),
		parseWebhook: jest.fn(),
		findPurchaseId: jest.fn(async () => null as string | null),
	} satisfies Record<keyof BillingPort, jest.Mock>
	const sync = new SyncPurchase(createNotification as unknown as CreateNotification, billing, emailService as never)
	return { state, audit, create, billing, sync }
}

const notices = () => createNotification.run.mock.calls.map(([input]) => [input.userId, input.title])

beforeEach(() => {
	createNotification.run.mockReset().mockResolvedValue({})
	emailService.send.mockReset().mockResolvedValue(undefined)
})

describe('conferir a compra', () => {
	it('entrega uma vez só, por mais que se repita, e avisa quem comprou', async () => {
		const { state, sync } = setup()
		await sync.run({ purchaseId: PURCHASE_ID })
		await sync.run({ purchaseId: PURCHASE_ID })

		expect(state.extraStorageMb).toBe(units)
		expect(state.purchase).toMatchObject({ status: 'paid', unitsDelivered: units, paymentIntentId: 'pi_1' })
		expect(state.purchase?.paidAt).toBeInstanceOf(Date)
		expect(notices()).toEqual([[BUYER_ID, 'Payment confirmed']])
		expect(emailService.send).toHaveBeenCalledTimes(1)
	})

	it.each(['pending', 'awaiting_payment', 'expired', 'failed'] as const)('não entrega em %s', async (status) => {
		const { state, sync } = setup({ payment: { ...paid, status } })
		await sync.run({ purchaseId: PURCHASE_ID })
		expect(state.extraStorageMb).toBe(0)
		expect(state.purchase).toMatchObject({ status, unitsDelivered: 0, paidAt: null })
	})

	it('reembolso parcial recolhe em proporção, e o total recolhe tudo', async () => {
		const { state, sync } = setup()
		await sync.run({ purchaseId: PURCHASE_ID })
		state.payment = { ...paid, refundedCents: amountCents / 2 }
		await sync.run({ purchaseId: PURCHASE_ID })
		expect(state.extraStorageMb).toBe(units / 2)
		state.payment = { ...paid, refundedCents: amountCents }
		await sync.run({ purchaseId: PURCHASE_ID })
		expect(state.extraStorageMb).toBe(0)
		expect(notices().map(([, title]) => title)).toEqual(['Payment confirmed', 'Refund issued', 'Refund issued'])
	})

	it('reembolso que o banco devolveu: entrega de novo e avisa os admins, com o valor que voltou', async () => {
		const { state, sync } = setup({ payment: { ...paid, refundedCents: amountCents } })
		await sync.run({ purchaseId: PURCHASE_ID })
		createNotification.run.mockClear()
		state.payment = { ...paid, refundedCents: 990 }
		await sync.run({ purchaseId: PURCHASE_ID })
		expect(state.extraStorageMb).toBe(Math.ceil((units * (amountCents - 990)) / amountCents))
		expect(createNotification.run.mock.calls).toEqual([
			[
				expect.objectContaining({
					userId: ADMIN_ID,
					title: 'Refund not completed',
					text: expect.stringContaining(formatMoney(amountCents - 990, 'brl', 'en')),
				}),
			],
		])
	})

	it('não avisa a conta apagada de vez; a que ainda pode voltar recebe', async () => {
		const gone = setup({ buyer: { nickname: `deleted_${BUYER_ID}`, deletedAt: NOW } })
		await gone.sync.run({ purchaseId: PURCHASE_ID })
		expect(gone.state.purchase?.status).toBe('paid')
		expect(notices()).toEqual([])
		expect(emailService.send).not.toHaveBeenCalled()

		await setup({ buyer: { deletedAt: NOW } }).sync.run({ purchaseId: PURCHASE_ID })
		expect(notices()).toEqual([[BUYER_ID, 'Payment confirmed']])
	})

	it('contestação suspende a entrega e avisa os admins; ganhar devolve; consulta do banco não suspende', async () => {
		const { state, sync } = setup()
		const stepTo = async (disputeStatus: string) => {
			state.payment = { ...paid, disputeStatus }
			await sync.run({ purchaseId: PURCHASE_ID })
			return state.extraStorageMb
		}
		await sync.run({ purchaseId: PURCHASE_ID })
		createNotification.run.mockClear()

		expect(await stepTo('warning_needs_response')).toBe(units)
		expect(await stepTo('needs_response')).toBe(0)
		expect(await stepTo('under_review')).toBe(0)
		expect(await stepTo('won')).toBe(units)
		expect(await stepTo('lost')).toBe(0)
		expect(notices()).toEqual([
			[ADMIN_ID, 'Disputed purchase'],
			[ADMIN_ID, 'Disputed purchase'],
			[ADMIN_ID, 'Dispute closed'],
			[ADMIN_ID, 'Dispute closed'],
		])
	})

	it('quem leu a Stripe antes de outra gravação lê de novo, sem entregar em dobro', async () => {
		const { state, billing, sync } = setup()
		billing.readPayment.mockImplementationOnce(async () => {
			// Enquanto esta conferência espera a Stripe, outra entrega e registra um reembolso.
			state.purchase = purchaseRow({ status: 'paid', version: 1, refundedCents: amountCents })
			state.payment = { ...paid, refundedCents: amountCents }
			return paid
		})
		await sync.run({ purchaseId: PURCHASE_ID })
		expect(billing.readPayment).toHaveBeenCalledTimes(2)
		expect(state.extraStorageMb).toBe(0)
		expect(state.purchase).toMatchObject({ refundedCents: amountCents, unitsDelivered: 0 })
	})

	it('desiste com 409 se sempre perde a corrida', async () => {
		const { state, billing, sync } = setup()
		billing.readPayment.mockImplementation(async () => {
			state.purchase!.version += 1
			return paid
		})
		await expect(sync.run({ purchaseId: PURCHASE_ID })).rejects.toMatchObject({ code: 'CONCURRENT_WRITE' })
		expect(state.extraStorageMb).toBe(0)
	})

	it('falha no aviso não desfaz a compra', async () => {
		const { state, sync } = setup()
		createNotification.run.mockRejectedValue(new Error('push'))
		emailService.send.mockRejectedValue(new Error('smtp'))
		await expect(sync.run({ purchaseId: PURCHASE_ID })).resolves.toMatchObject({ purchase: { status: 'paid' } })
		expect(state.extraStorageMb).toBe(units)
	})
})

describe('abrir o pagamento', () => {
	const start = ({ sync, billing }: ReturnType<typeof setup>, productKey = 'storage_10gb') =>
		new StartCheckout(sync, billing).run({ userId: BUYER_ID, productKey, locale: 'pt' })

	it('grava a compra com o mesmo id que foi para a Stripe e o preço do servidor', async () => {
		const context = setup({ purchase: null })
		const { purchaseId, checkoutUrl } = await start(context)
		expect(checkoutUrl).toBe('https://stripe.test/2')
		expect(context.billing.createCheckout).toHaveBeenCalledWith(
			expect.objectContaining({
				purchaseId,
				amountCents,
				productName: '10 GB de espaço extra',
				successUrl: expect.stringMatching(new RegExp(`/pt/store\\?purchase=${purchaseId}$`)),
			})
		)
		expect(context.create).toHaveBeenCalledWith({
			data: expect.objectContaining({ id: purchaseId, userId: BUYER_ID, units, checkoutSessionId: 'cs_2' }),
		})
	})

	it('devolve a página já aberta; com outro preço, abre outra', async () => {
		const open: PaymentState = { ...paid, status: 'pending', checkoutUrl: 'https://stripe.test/1' }
		const same = setup({ payment: open })
		await expect(start(same)).resolves.toEqual({ purchaseId: PURCHASE_ID, checkoutUrl: 'https://stripe.test/1' })
		expect(same.billing.createCheckout).not.toHaveBeenCalled()

		const oldPrice = setup({ purchase: purchaseRow({ amountCents: 1 }), payment: open })
		await expect(start(oldPrice)).resolves.toMatchObject({ checkoutUrl: 'https://stripe.test/2' })
	})

	it('recusa enquanto outro pagamento do produto está sendo confirmado', async () => {
		const context = setup({ payment: { ...paid, status: 'awaiting_payment' } })
		await expect(start(context)).rejects.toMatchObject({ code: 'PURCHASE_PENDING', statusCode: 409 })
	})

	it('compra que a Stripe não conhece mais não trava a próxima; outra falha interrompe', async () => {
		const switched = setup()
		switched.billing.readPayment.mockRejectedValue(new PaymentNotFoundError())
		await expect(start(switched)).resolves.toMatchObject({ checkoutUrl: 'https://stripe.test/2' })

		const down = setup()
		down.billing.readPayment.mockRejectedValue(new Error('fora do ar'))
		await expect(start(down)).rejects.toThrow('fora do ar')
		expect(down.billing.createCheckout).not.toHaveBeenCalled()
	})

	it('recusa produto desconhecido e loja desligada', async () => {
		await expect(start(setup(), 'constructor')).rejects.toMatchObject({ statusCode: 400 })
		const off = setup()
		off.billing.isEnabled.mockReturnValue(false)
		await expect(start(off)).rejects.toMatchObject({ statusCode: 404 })
	})
})

it('ninguém confere a compra de outra pessoa', async () => {
	const { sync, billing } = setup()
	const refresh = (userId: string) => new RefreshPurchase(sync).run({ userId, purchaseId: PURCHASE_ID })
	await expect(refresh(ADMIN_ID)).rejects.toMatchObject({ statusCode: 404 })
	expect(billing.readPayment).not.toHaveBeenCalled()
	await expect(refresh(BUYER_ID)).resolves.toMatchObject({ status: 'paid' })
})

describe('reembolsar', () => {
	const refund = ({ sync, billing }: ReturnType<typeof setup>, extra: object = {}) =>
		new RefundPurchase(sync, billing).run({
			adminId: ADMIN_ID,
			purchaseId: PURCHASE_ID,
			amountCents: 990,
			seenRefundedCents: 0,
			requestId: 'r1',
			...extra,
		})

	it('devolve, audita e já mostra o novo estado', async () => {
		const context = setup()
		await expect(refund(context)).resolves.toMatchObject({ refundedCents: 990 })
		expect(context.billing.refund).toHaveBeenCalledWith({
			paymentIntentId: 'pi_1',
			amountCents: 990,
			idempotencyKey: 'r1',
		})
		expect(context.audit).toEqual([
			expect.objectContaining({ action: 'admin.purchase_refunded', actorId: ADMIN_ID, targetUserId: BUYER_ID }),
		])
	})

	it('repetir o pedido, passar do valor, não estar paga ou não ser admin: não chega à Stripe', async () => {
		const context = setup()
		await refund(context)
		context.billing.refund.mockClear()
		await expect(refund(context)).rejects.toMatchObject({ code: 'PURCHASE_CHANGED' })
		await expect(refund(context, { seenRefundedCents: 990, amountCents })).rejects.toMatchObject({
			code: 'PURCHASE_CHANGED',
		})
		await expect(refund(context, { adminId: BUYER_ID })).rejects.toMatchObject({ statusCode: 403 })
		expect(context.billing.refund).not.toHaveBeenCalled()

		const unpaid = setup({ payment: { ...paid, status: 'awaiting_payment' } })
		await expect(refund(unpaid)).rejects.toMatchObject({ code: 'PURCHASE_NOT_PAID' })
	})
})

describe('webhook', () => {
	const receive = ({ sync, billing }: ReturnType<typeof setup>, event: object) => {
		billing.parseWebhook.mockResolvedValue({
			id: 'evt',
			type: 'x',
			purchaseId: null,
			paymentIntentId: null,
			subscriberId: null,
			...event,
		})
		return new ProcessBillingWebhook(sync, {} as SyncSubscription, billing).run({ rawBody: '{}', signature: 'v1' })
	}

	it('acha a compra pelo id, pelo pagamento gravado ou perguntando à Stripe', async () => {
		const byId = setup()
		await receive(byId, { purchaseId: PURCHASE_ID })
		expect(byId.state.purchase?.status).toBe('paid')

		const byPayment = setup()
		await receive(byPayment, { paymentIntentId: 'pi_1' })
		expect(byPayment.state.purchase?.status).toBe('paid')
		expect(byPayment.billing.findPurchaseId).not.toHaveBeenCalled()
	})

	it('ignora pagamento de outro sistema, e falha faz a Stripe enviar de novo', async () => {
		const other = setup({ purchase: null })
		await expect(receive(other, { paymentIntentId: 'pi_9' })).resolves.toBeUndefined()
		expect(other.billing.findPurchaseId).toHaveBeenCalledWith('pi_9')
		expect(other.billing.readPayment).not.toHaveBeenCalled()

		const down = setup()
		down.billing.readPayment.mockRejectedValue(new Error('fora do ar'))
		await expect(receive(down, { purchaseId: PURCHASE_ID })).rejects.toThrow('fora do ar')
	})
})

it('a tarefa periódica entrega o que o webhook perdeu, e uma falha não a interrompe', async () => {
	const { state, billing, sync } = setup()
	await expect(new SweepBilling(sync, {} as SyncSubscription).run()).resolves.toEqual({ checked: 2, failed: 0 })
	expect(state.extraStorageMb).toBe(units)

	const before = state.purchase!.checkedAt
	state.purchase!.checkedAt = new Date(0)
	billing.readPayment.mockRejectedValue(new Error('fora do ar'))
	await expect(new SweepBilling(sync, {} as SyncSubscription).run()).resolves.toEqual({ checked: 0, failed: 2 })
	expect(state.purchase!.checkedAt.getTime()).toBeGreaterThanOrEqual(before.getTime())
})
