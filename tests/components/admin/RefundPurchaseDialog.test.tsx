/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { RefundPurchaseDialog } from '@/components/admin/RefundPurchaseDialog'
import { ApiClientError } from '@/lib/api-error'
import type { AdminPurchaseRow } from '@/lib/billing-client'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const refund = jest.fn()
const toast = jest.fn()

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'pt' }))
jest.mock('@/design-system/Toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/lib/billing-client', () => ({ refundPurchaseRequest: (...args: unknown[]) => refund(...args) }))

const purchase = {
	id: 'p1',
	productKey: 'storage_10gb',
	amountCents: 1990,
	refundedCents: 990,
	currency: 'brl',
	buyerNickname: 'ana',
} as AdminPurchaseRow

const submitButton = () => [...document.querySelectorAll('button')].find(({ textContent }) => textContent === 'refund')!

const fill = (value: string) =>
	act(async () => {
		const field = document.querySelector('input')!
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value)
		field.dispatchEvent(new Event('input', { bubbles: true }))
	})

const submit = () =>
	act(async () => {
		document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
	})

let ids = 0
beforeEach(() => {
	ids = 0
	refund.mockReset()

	Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: () => `id-${(ids += 1)}` })
})

it('sugere o que falta devolver, recusa valor fora do limite e repete com o mesmo id', async () => {
	refund.mockRejectedValueOnce(new ApiClientError('x', 'NETWORK', 'network')).mockResolvedValue({})
	const onChanged = jest.fn()
	const { unmount } = renderInJsdom(
		<RefundPurchaseDialog purchase={purchase} onClose={jest.fn()} onChanged={onChanged} />
	)
	expect(document.querySelector('input')!.value).toBe('10.00')

	for (const invalid of ['10.01', '0', '']) {
		await fill(invalid)
		expect(submitButton().disabled).toBe(true)
	}
	await fill('4.35')
	await submit()
	expect(toast).toHaveBeenLastCalledWith({ variant: 'error', title: 'refundError' })
	expect(onChanged).not.toHaveBeenCalled()

	await submit()
	const sent = ['p1', { amountCents: 435, seenRefundedCents: 990, requestId: 'id-1' }]
	expect(refund.mock.calls).toEqual([sent, sent])
	expect(onChanged).toHaveBeenCalledTimes(1)
	unmount()
})

it('depois de uma recusa da Stripe, tenta com outro id', async () => {
	refund.mockRejectedValue(new ApiClientError('x', 'REFUND_REJECTED'))
	const { unmount } = renderInJsdom(
		<RefundPurchaseDialog purchase={purchase} onClose={jest.fn()} onChanged={jest.fn()} />
	)
	await submit()
	await submit()
	const [first, second] = refund.mock.calls.map(([, { requestId }]) => requestId)
	expect(second).not.toBe(first)
	unmount()
})
