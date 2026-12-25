/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { PlansSection } from '@/components/store/PlansSection'
import type { SubscriptionReturn } from '@/components/store/useSubscription'
import { renderInJsdom } from '../../helpers/renderInJsdom'

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string, values?: Record<string, unknown>) =>
		values ? `${key}:${JSON.stringify(values)}` : key,
	useFormatter: () => ({ dateTime: (date: Date) => date.toISOString().slice(0, 10) }),
	useLocale: () => 'pt',
}))
jest.mock('@/design-system/Toast', () => ({ useToast: () => ({ toast: jest.fn() }) }))

const get = jest.fn()
const refresh = jest.fn()
jest.mock('@/lib/billing-client', () => ({
	getSubscriptionRequest: () => get(),
	refreshSubscriptionRequest: () => refresh(),
}))

const plus = {
	planKey: 'plus',
	interval: 'month',
	status: 'active',
	active: true,
	open: true,
	currentPeriodEnd: '2027-01-24T12:00:00.000Z',
	endsAt: null,
}

function render(props: { returned?: SubscriptionReturn; impersonating?: boolean } = {}) {
	return renderInJsdom(<PlansSection impersonating={false} {...props} />)
}

const text = () => document.querySelector('[data-testid="plans"]')!.textContent
const wait = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
	jest.useFakeTimers()
	get.mockReset()
	refresh.mockReset()
})
afterEach(() => jest.useRealTimers())

it.each([
	['em dia', plus, 'planRenews:{"date":"2027-01-24"}'],
	['cancelada', { ...plus, endsAt: plus.currentPeriodEnd }, 'planEnds:{"date":"2027-01-24"}'],
	['recusada', { ...plus, status: 'past_due' }, 'planPastDue'],
	['suspensa', { ...plus, status: 'unpaid', active: false }, 'planSuspended'],
	['de um plano que saiu do código', { ...plus, planKey: null }, 'unknownPlan'],
])('assinatura %s: situação e portal, sem oferecer outra', async (_name, subscription, expected) => {
	get.mockResolvedValue(subscription)
	const { unmount } = render()
	await wait(0)
	expect(text()).toContain(expected)
	expect(text()).toContain('managePlan')
	expect(text()).not.toContain('plansHint')
	unmount()
})

it('sem assinatura, mostra os planos e troca entre mês e ano', async () => {
	get.mockResolvedValue({ ...plus, status: 'canceled', active: false, open: false })
	const { unmount } = render()
	await wait(0)
	expect(text()).toMatch(/pricePer\.month.*14,90/)
	const yearly = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')][1]
	await act(async () => yearly.click())
	expect(text()).toMatch(/pricePer\.year.*149,00/)
	unmount()
})

it('na volta de quem assinou, pergunta à Stripe até o plano ficar ativo', async () => {
	refresh.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('rede')).mockResolvedValue(plus)
	const { unmount } = render({ returned: 'started' })
	await wait(0)
	expect(text()).toContain('returnAwaiting')
	expect(document.querySelectorAll('li button:not([disabled])')).toHaveLength(0)
	await wait(3000)
	expect(text()).toContain('returnError')
	await wait(3000)
	expect(text()).toContain('subscriptionActive')
	await wait(60_000)
	expect(refresh).toHaveBeenCalledTimes(3)
	unmount()
})

it('na volta do portal, confere uma vez e não diz nada', async () => {
	refresh.mockResolvedValue(null)
	const { unmount } = render({ returned: 'changed' })
	await wait(60_000)
	expect(refresh).toHaveBeenCalledTimes(1)
	expect(document.querySelector('[role="status"]')).toBeNull()
	unmount()
})

it('em impersonamento, nada pode ser assinado', async () => {
	get.mockResolvedValue(null)
	const { unmount } = render({ impersonating: true })
	await wait(0)
	expect(document.querySelectorAll('li button:not([disabled])')).toHaveLength(0)
	unmount()
})
