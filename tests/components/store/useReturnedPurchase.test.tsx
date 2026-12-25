/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { useReturnedPurchase } from '@/components/store/useReturnedPurchase'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const refresh = jest.fn()
jest.mock('@/lib/billing-client', () => ({ refreshPurchaseRequest: (...args: unknown[]) => refresh(...args) }))

const onChecked = jest.fn()
const paid = { status: 'paid', amountCents: 1990, refundedCents: 0, disputed: false }

function Probe({ id }: { id?: string }) {
	return <output>{String(useReturnedPurchase(id, onChecked))}</output>
}

const shown = () => document.querySelector('output')!.textContent
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
	jest.useFakeTimers()
	refresh.mockReset()
})
afterEach(() => jest.useRealTimers())

it('confere até a compra ser paga, passando por uma falha de rede', async () => {
	refresh
		.mockResolvedValueOnce({ status: 'awaiting_payment' })
		.mockRejectedValueOnce(new Error('rede'))
		.mockResolvedValue(paid)
	const { unmount } = renderInJsdom(<Probe id="p1" />)
	expect(shown()).toBe('checking')
	await wait(0)
	expect(shown()).toBe('awaiting')
	await wait(3000)
	expect(shown()).toBe('error')
	await wait(3000)
	expect(shown()).toBe('paid')
	await wait(60_000)
	expect(refresh).toHaveBeenCalledTimes(3)
	unmount()
})

it('para de perguntar depois de um tempo, e sem compra na volta não pergunta', async () => {
	refresh.mockResolvedValue({ status: 'awaiting_payment' })
	const first = renderInJsdom(<Probe id="p1" />)
	await wait(120_000)
	expect(refresh).toHaveBeenCalledTimes(10)
	first.unmount()

	refresh.mockClear()
	const second = renderInJsdom(<Probe />)
	await wait(5000)
	expect(shown()).toBe('null')
	expect(refresh).not.toHaveBeenCalled()
	second.unmount()
})

it.each([
	['contestada', { disputed: true }, 'null'],
	['toda devolvida', { refundedCents: 1990 }, 'null'],
	['devolvida em parte', { refundedCents: 990 }, 'paid'],
])('endereço antigo de compra %s', async (_name, change, expected) => {
	refresh.mockResolvedValue({ ...paid, ...change })
	const { unmount } = renderInJsdom(<Probe id="p1" />)
	await wait(0)
	expect(shown()).toBe(expected)
	unmount()
})
