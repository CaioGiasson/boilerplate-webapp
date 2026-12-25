/**
 * @jest-environment jsdom
 */
import { act, useEffect } from 'react'
import { useProfileForm, type ProfileFormModel } from '@/components/auth/useProfileForm'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const listSessionsRequest = jest.fn()
const getUserStorageStatsRequest = jest.fn()
const auth = { user: { id: 'u1', nickname: 'ada', name: 'Ada' }, setUser: jest.fn(), loading: false }
const router = { replace: jest.fn() }
const toast = jest.fn()
const t = (key: string) => key

jest.mock('next-intl', () => ({
	useTranslations: () => t,
	useLocale: () => 'pt',
	useFormatter: () => ({ dateTime: (date: Date) => date.toISOString() }),
}))
jest.mock('@/i18n/navigation', () => ({ useRouter: () => router }))
jest.mock('@/design-system', () => ({ useToast: () => ({ toast }) }))
jest.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => auth }))
jest.mock('@/lib/auth-client', () => ({
	ApiClientError: class extends Error {},
	listSessionsRequest: () => listSessionsRequest(),
	getUserStorageStatsRequest: () => getUserStorageStatsRequest(),
}))

let form: ProfileFormModel
function Probe({ onModel }: { onModel: (model: ProfileFormModel) => void }) {
	const model = useProfileForm()
	useEffect(() => {
		if (model.ready) onModel(model)
	})
	return null
}

describe('seções do perfil que buscam ao abrir', () => {
	beforeEach(() => jest.clearAllMocks())

	it.each([
		['active-sessions', listSessionsRequest, { sessions: [] }],
		['statistics', getUserStorageStatsRequest, { fileCount: 0, usedBytes: 0, quotaBytes: 1 }],
	])('%s: busca uma vez por abertura até dar certo', async (section, request, result) => {
		const view = renderInJsdom(<Probe onModel={(model) => (form = model)} />)
		const toggle = (value: string) => act(async () => form.setOpenAccordion(value))
		expect(request).not.toHaveBeenCalled()

		// Com a API fora, uma tentativa e um aviso: não pode repetir sozinha.
		request.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(result)
		await toggle(section)
		expect(request).toHaveBeenCalledTimes(1)
		expect(toast).toHaveBeenCalledTimes(1)

		await toggle('')
		await toggle(section)
		await toggle('')
		await toggle(section)
		expect(request).toHaveBeenCalledTimes(2)
		view.unmount()
	})
})
