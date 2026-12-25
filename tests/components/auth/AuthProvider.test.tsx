/**
 * @jest-environment jsdom
 */
import { act, useEffect } from 'react'
import { AuthProvider, useAuth } from '@/components/auth/AuthProvider'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const fetchMock = jest.fn()
const toast = jest.fn()
const router = { replace: jest.fn(), push: jest.fn() }
const t = (key: string) => key
const setTheme = jest.fn()

jest.mock('next-intl', () => ({ useLocale: () => 'pt', useTranslations: () => t }))
jest.mock('@/i18n/navigation', () => ({ useRouter: () => router, usePathname: () => '/' }))
jest.mock('@/components/theme-provider', () => ({ useTheme: () => ({ setTheme }) }))
jest.mock('@/design-system/Toast', () => ({ useToast: () => ({ toast }) }))

const ADA = { id: 'u1', nickname: 'ada', settings: [], photoUrl: 'https://img.example/a?sig=1' }
const answer = (status: number, user?: object) => ({
	ok: status < 400,
	status,
	json: async () => ({ success: status < 400, message: '', data: user && { user } }),
})

type Auth = ReturnType<typeof useAuth>
let auth: Auth
function Probe({ onAuth }: { onAuth: (value: Auth) => void }) {
	const value = useAuth()
	useEffect(() => {
		onAuth(value)
	})
	return null
}

const wait = (ms = 0) => act(async () => jest.advanceTimersByTimeAsync(ms))
const returnToTab = async () => {
	act(() => void document.dispatchEvent(new Event('visibilitychange')))
	await wait()
}

describe('AuthProvider', () => {
	let view: ReturnType<typeof renderInJsdom>
	const mount = async () => {
		view = renderInJsdom(
			<AuthProvider>
				<Probe onAuth={(value) => (auth = value)} />
			</AuthProvider>
		)
		await wait()
	}

	beforeEach(() => {
		jest.useFakeTimers()
		jest.clearAllMocks()
		fetchMock.mockReset().mockResolvedValue(answer(200, ADA))
		globalThis.fetch = fetchMock
		Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
	})
	afterEach(() => {
		view.unmount()
		jest.useRealTimers()
	})

	it.each([
		['503', () => Promise.resolve(answer(503))],
		['falha de rede', () => Promise.reject(new TypeError('fetch failed'))],
	])('%s ao voltar para a aba mantém a pessoa na tela', async (_name, failure) => {
		await mount()
		fetchMock.mockImplementation(failure)
		await returnToTab()
		await wait(60_000)
		expect(auth.user?.nickname).toBe('ada')
		expect(auth.loading).toBe(false)
	})

	it.each([401, 403])('%s ao voltar para a aba encerra a sessão na tela', async (status) => {
		await mount()
		fetchMock.mockResolvedValue(answer(status))
		await returnToTab()
		expect(auth.user).toBeNull()
		expect(auth.loading).toBe(false)
	})

	it('se a primeira consulta falha, continua carregando e repete até saber', async () => {
		fetchMock.mockResolvedValueOnce(answer(503)).mockResolvedValueOnce(answer(503))
		await mount()
		expect(auth).toMatchObject({ user: null, loading: true })
		await wait(1000)
		expect(auth.loading).toBe(true)
		await wait(2000)
		expect(auth).toMatchObject({ user: { nickname: 'ada' }, loading: false })
		await wait(120_000)
		expect(fetchMock).toHaveBeenCalledTimes(3)
		expect(toast.mock.calls).toEqual([[{ variant: 'error', title: 'server' }]])
	})

	it('voltar para a aba sem mudança mantém o mesmo objeto, mesmo com a URL da foto assinada de novo', async () => {
		await mount()
		const before = auth.user
		fetchMock.mockResolvedValue(answer(200, { ...ADA, photoUrl: 'https://img.example/a?sig=2' }))
		await returnToTab()
		expect(auth.user).toBe(before)

		fetchMock.mockResolvedValue(answer(200, { ...ADA, id: 'u2', nickname: 'grace' }))
		await returnToTab()
		expect(auth.user?.nickname).toBe('grace')
	})

	it('voltar para a aba depois de salvar o perfil mantém o mesmo objeto', async () => {
		await mount()
		const saved = { ...ADA } as never
		act(() => auth.setUser(saved))
		await returnToTab()
		expect(auth.user).toBe(saved)
	})

	it('resposta de uma consulta anterior ao login não desfaz o login', async () => {
		let reply: (value: unknown) => void = () => undefined
		fetchMock.mockReturnValueOnce(new Promise((resolve) => (reply = resolve)))
		await mount()
		act(() => auth.setUser(ADA as never))
		await act(async () => reply(answer(401)))
		expect(auth.user?.nickname).toBe('ada')
	})

	it('se a saída falha, a pessoa continua na tela e é avisada', async () => {
		await mount()
		fetchMock.mockResolvedValue(answer(503))
		await act(async () => auth.logout())
		expect(auth.user?.nickname).toBe('ada')
		expect(toast).toHaveBeenCalledWith({ variant: 'error', title: 'server' })
		expect(router.push).not.toHaveBeenCalled()

		fetchMock.mockResolvedValue({ ok: true, status: 204 })
		await act(async () => auth.logout())
		expect(auth.user).toBeNull()
		expect(router.push).toHaveBeenCalledWith('/')
	})
})
