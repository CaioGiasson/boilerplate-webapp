/**
 * @jest-environment jsdom
 */
import { act, useEffect } from 'react'
import { useCaptcha } from '@/components/auth/useCaptcha'
import { loadTurnstile, type TurnstileOptions } from '@/lib/turnstile'
import { renderInJsdom } from '../../helpers/renderInJsdom'

jest.mock('next-intl', () => ({ useLocale: () => 'pt' }))
jest.mock('@/components/theme-provider', () => ({ useTheme: () => ({ theme: 'dark' }) }))
jest.mock('@/lib/turnstile', () => ({ loadTurnstile: jest.fn() }))

const load = jest.mocked(loadTurnstile)
const api = { render: jest.fn(), reset: jest.fn(), remove: jest.fn() }
const send = jest.fn(async (token?: string) => token)
const widget = () => api.render.mock.lastCall![1] as TurnstileOptions

let captcha: ReturnType<typeof useCaptcha>
function Form({ siteKey, hidden }: { siteKey?: string; hidden?: boolean }) {
	const current = useCaptcha(siteKey, 'login')
	useEffect(() => {
		captcha = current
	})
	return hidden ? null : <form>{current.field}</form>
}

async function mount(siteKey?: string) {
	const view = renderInJsdom(<Form siteKey={siteKey} />)
	await act(async () => undefined)
	return view
}

describe('useCaptcha', () => {
	beforeEach(() => {
		jest.useFakeTimers()
		jest.clearAllMocks()
		api.render.mockReturnValue('w1')
		load.mockResolvedValue(api)
	})
	afterEach(() => jest.useRealTimers())

	it('sem chave, não carrega nada e envia direto', async () => {
		const { container, unmount } = await mount()
		expect(container.innerHTML).toBe('<form></form>')
		expect(load).not.toHaveBeenCalled()
		await captcha.withToken(send)
		expect(send).toHaveBeenCalledWith()
		unmount()
	})

	it('espera o token, envia e pede outro, mesmo se o envio falhar', async () => {
		const { unmount } = await mount('site')
		expect(widget()).toMatchObject({ sitekey: 'site', action: 'login', language: 'pt', theme: 'dark' })

		const sent = captcha.withToken(send)
		expect(send).not.toHaveBeenCalled()
		widget().callback('token-1')
		await expect(sent).resolves.toBe('token-1')
		expect(api.reset).toHaveBeenCalledWith('w1')

		widget().callback('token-2')
		await expect(captcha.withToken(() => Promise.reject(new Error('senha errada')))).rejects.toThrow('senha errada')
		expect(api.reset).toHaveBeenCalledTimes(2)
		unmount()
		expect(api.remove).toHaveBeenCalledWith('w1')
	})

	it('não envia token vencido, e desiste depois de 30 s', async () => {
		const { unmount } = await mount('site')
		widget().callback('velho')
		widget()['expired-callback']()
		const sent = expect(captcha.withToken(send)).rejects.toMatchObject({ code: 'CAPTCHA_FAILED' })
		await jest.advanceTimersByTimeAsync(30_000)
		await sent
		expect(send).not.toHaveBeenCalled()
		unmount()
	})

	it('erro do widget libera a espera', async () => {
		const { unmount } = await mount('site')
		const sent = expect(captcha.withToken(send)).rejects.toMatchObject({ code: 'CAPTCHA_FAILED' })
		expect(widget()['error-callback']()).toBe(true)
		await sent
		unmount()
	})

	it('script que não carregou falha na hora, e o envio seguinte tenta de novo', async () => {
		load.mockRejectedValueOnce(new Error('bloqueado'))
		const { unmount } = await mount('site')
		await act(() => expect(captcha.withToken(send)).rejects.toMatchObject({ code: 'CAPTCHA_FAILED' }))
		expect(api.render).toHaveBeenCalledTimes(1)
		widget().callback('token')
		await expect(captcha.withToken(send)).resolves.toBe('token')
		unmount()
	})

	it('monta outro widget quando o formulário some e volta, como no passo do 2FA', async () => {
		const { root, unmount } = await mount('site')
		await act(async () => root.render(<Form siteKey="site" hidden />))
		expect(api.remove).toHaveBeenCalledTimes(1)
		await act(async () => root.render(<Form siteKey="site" />))
		expect(api.render).toHaveBeenCalledTimes(2)
		unmount()
	})
})
