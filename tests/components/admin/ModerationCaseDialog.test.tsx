/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { ModerationCaseDialog } from '@/components/admin/ModerationCaseDialog'
import { ApiClientError } from '@/lib/api-error'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const getCase = jest.fn()
const decide = jest.fn()
const toast = jest.fn()

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string) => key,
	useFormatter: () => ({ dateTime: () => 'data' }),
}))
jest.mock('@/design-system/Toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/lib/moderation-client', () => ({
	getModerationCaseRequest: (...args: unknown[]) => getCase(...args),
	decideModerationRequest: (...args: unknown[]) => decide(...args),
}))

const caseAt = (updatedAt: string) => ({
	contentType: 'account',
	contentId: 'abc',
	status: 'open',
	label: 'ana',
	ownerNickname: 'ana',
	reportCount: 0,
	reports: [],
	decisions: [],
	appealText: null,
	updatedAt,
})

const dismiss = () =>
	act(async () => {
		const buttons = [...document.querySelectorAll('button')]
		buttons.find(({ textContent }) => textContent === 'decisions.dismiss')?.click()
	})

it('se o caso mudou, recarrega e mantém o motivo; a nova tentativa usa a versão atual', async () => {
	getCase.mockResolvedValueOnce(caseAt('v1')).mockResolvedValue(caseAt('v2'))
	decide.mockRejectedValueOnce(new ApiClientError('x', 'CASE_CHANGED')).mockResolvedValue(undefined)
	const onDecided = jest.fn()
	const { unmount } = renderInJsdom(<ModerationCaseDialog caseId="c1" onClose={jest.fn()} onDecided={onDecided} />)
	await act(async () => undefined)

	await act(async () => {
		const field = document.querySelector('textarea')!
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(field, 'sem problema')
		field.dispatchEvent(new Event('input', { bubbles: true }))
	})
	await dismiss()
	expect(toast).toHaveBeenLastCalledWith({ variant: 'error', title: 'caseChanged' })
	expect(onDecided).not.toHaveBeenCalled()

	await dismiss()
	expect(decide).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'sem problema', seenAt: 'v2' }))
	expect(onDecided).toHaveBeenCalledTimes(1)
	unmount()
})
