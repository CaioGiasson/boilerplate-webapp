/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { ApiClientError } from '@/lib/api-error'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const reportContentRequest = jest.fn()
const toast = jest.fn()

jest.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
jest.mock('@/design-system/Toast', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/lib/moderation-client', () => ({
	reportContentRequest: (...args: unknown[]) => reportContentRequest(...args),
}))

async function submit() {
	const onClose = jest.fn()
	const { unmount } = renderInJsdom(<ReportDialog contentType="account" contentId="abc" onClose={onClose} />)
	await act(async () => {
		document.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
	})
	unmount()
	return onClose
}

describe('ReportDialog', () => {
	beforeEach(() => {
		reportContentRequest.mockReset()
		toast.mockReset()
	})

	it('envia o motivo e fecha', async () => {
		reportContentRequest.mockResolvedValue(undefined)
		const onClose = await submit()

		expect(reportContentRequest).toHaveBeenCalledWith({
			contentType: 'account',
			contentId: 'abc',
			reason: 'spam',
			details: undefined,
		})
		expect(toast).toHaveBeenCalledWith({ variant: 'success', title: 'reportSent' })
		expect(onClose).toHaveBeenCalled()
	})

	it.each([
		['ALREADY_REPORTED', 'reportAlready'],
		['EMAIL_NOT_VERIFIED', 'reportEmailNotVerified'],
		['SERVER_ERROR', 'reportFailed'],
	])('erro %s mostra %s e mantém o diálogo aberto', async (code, title) => {
		reportContentRequest.mockRejectedValue(new ApiClientError('x', code))
		const onClose = await submit()

		expect(toast).toHaveBeenCalledWith({ variant: 'error', title })
		expect(onClose).not.toHaveBeenCalled()
	})
})
