/**
 * @jest-environment jsdom
 */
import { act, useEffect } from 'react'
import { useProfileForm, type ProfileFormModel } from '@/components/auth/useProfileForm'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const checkNicknameExists = jest.fn()
const updateProfileRequest = jest.fn()
const auth = { user: { id: 'u1', nickname: 'ada', name: 'Ada' }, setUser: jest.fn(), loading: false }
const router = { replace: jest.fn() }
const t = (key: string) => key

jest.mock('next-intl', () => ({
	useTranslations: () => t,
	useLocale: () => 'pt',
	useFormatter: () => ({ dateTime: (date: Date) => date.toISOString() }),
}))
jest.mock('@/i18n/navigation', () => ({ useRouter: () => router }))
jest.mock('@/design-system', () => ({ useToast: () => ({ toast: jest.fn() }) }))
jest.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => auth }))
jest.mock('@/lib/auth-client', () => ({
	ApiClientError: class extends Error {},
	checkNicknameExists: (nickname: string) => checkNicknameExists(nickname),
	updateProfileRequest: () => updateProfileRequest(),
}))

let form: ProfileFormModel
function Probe({ onModel }: { onModel: (model: ProfileFormModel) => void }) {
	const model = useProfileForm()
	useEffect(() => {
		if (model.ready) onModel(model)
	})
	return null
}

async function type(nickname: string, waitMs = 500) {
	act(() => form.setNickname(nickname))
	await act(async () => jest.advanceTimersByTimeAsync(waitMs))
}

describe('apelido no perfil', () => {
	let view: ReturnType<typeof renderInJsdom>
	beforeEach(() => {
		jest.useFakeTimers()
		checkNicknameExists.mockReset().mockResolvedValue(true)
		view = renderInJsdom(<Probe onModel={(model) => (form = model)} />)
	})
	afterEach(() => {
		view.unmount()
		jest.useRealTimers()
	})

	it('o próprio apelido não é consultado nem mostra mensagem, mesmo com outra caixa', async () => {
		expect(form.nicknameStatus).toBe('idle')
		await type(' ADA ')
		expect(form.nicknameStatus).toBe('idle')
		expect(checkNicknameExists).not.toHaveBeenCalled()
	})

	it('apelido de outra pessoa aparece como em uso, e um livre como disponível', async () => {
		await type('grace')
		expect(form.nicknameStatus).toBe('taken')
		checkNicknameExists.mockResolvedValue(false)
		await type('livre')
		expect(form.nicknameStatus).toBe('available')
	})

	it('resposta atrasada não vale para o apelido que a pessoa já voltou a usar', async () => {
		let answer: (exists: boolean) => void = () => undefined
		checkNicknameExists.mockReturnValue(new Promise((resolve) => (answer = resolve)))
		await type('grace')
		await type('ada')
		await act(async () => answer(true))
		expect(form.nicknameStatus).toBe('idle')
	})

	it('falha de rede não mostra mensagem nem impede salvar', async () => {
		checkNicknameExists.mockRejectedValue(new Error('offline'))
		await type('grace')
		expect(form.nicknameStatus).toBe('idle')
	})

	it('salvar antes da checagem não faz o próprio apelido novo aparecer como em uso', async () => {
		let save: (user: unknown) => void = () => undefined
		updateProfileRequest.mockReturnValue(new Promise((resolve) => (save = resolve)))
		await type('grace', 100)
		act(() => void form.saveProfile({ preventDefault: jest.fn() } as unknown as React.FormEvent))
		await act(async () => jest.advanceTimersByTimeAsync(1000))
		expect(checkNicknameExists).not.toHaveBeenCalled()

		const updated = { ...auth.user, nickname: 'grace' }
		await act(async () => save(updated))
		expect(auth.setUser).toHaveBeenCalledWith(updated)
	})
})
