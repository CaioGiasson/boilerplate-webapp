/**
 * @jest-environment jsdom
 */
import * as React from 'react'
import { act } from 'react'
import { ToastProvider, useToast } from '@/design-system/Toast'
import { renderInJsdom } from '../helpers/renderInJsdom'

jest.mock('next-intl', () => ({
	useTranslations: () => (key: string) => key,
}))

jest.mock('@/i18n/navigation', () => ({
	usePathname: () => '/',
}))

const TOAST_EXIT_MS = 200

function Trigger() {
	const { toast } = useToast()
	return (
		<>
			<button type="button" data-testid="fire" onClick={() => toast({ variant: 'error', title: 'Falhou' })} />
			<button type="button" data-testid="save" onClick={() => toast({ variant: 'success', title: 'Salvo' })} />
		</>
	)
}

describe('ToastProvider', () => {
	let rendered: ReturnType<typeof renderInJsdom>

	beforeEach(() => {
		jest.useFakeTimers()
		if (!globalThis.crypto?.randomUUID) {
			Object.defineProperty(globalThis, 'crypto', {
				value: { randomUUID: () => `id-${Math.random()}` },
				configurable: true,
			})
		}
		rendered = renderInJsdom(
			<ToastProvider>
				<Trigger />
			</ToastProvider>
		)
	})

	afterEach(() => {
		rendered.unmount()
		jest.useRealTimers()
	})

	function fire(trigger = 'fire') {
		act(() => {
			;(rendered.container.querySelector(`[data-testid="${trigger}"]`) as HTMLButtonElement).click()
		})
	}

	it('mostra o toast disparado', () => {
		fire()
		expect(document.querySelector('[data-testid="toast-error"]')?.textContent).toContain('Falhou')
	})

	it('fecha o toast ao clicar nele', () => {
		fire()
		act(() => {
			;(document.querySelector('[data-testid="toast-error"]') as HTMLElement).click()
			jest.advanceTimersByTime(TOAST_EXIT_MS)
		})
		expect(document.querySelector('[data-testid="toast-error"]')).toBeNull()
	})

	it('fecha o toast pelo botão de dispensar', () => {
		fire()
		act(() => {
			;(document.querySelector('[data-testid="toast-dismiss"]') as HTMLElement).click()
			jest.advanceTimersByTime(TOAST_EXIT_MS)
		})
		expect(document.querySelector('[data-testid="toast-error"]')).toBeNull()
	})

	it('sucesso fecha quando a barra termina; erro não tem barra', () => {
		fire()
		expect(document.querySelector('[data-testid="toast-progress"]')).toBeNull()

		fire('save')
		act(() => {
			document
				.querySelector('[data-testid="toast-progress"]')!
				.dispatchEvent(new Event('animationend', { bubbles: true }))
			jest.advanceTimersByTime(TOAST_EXIT_MS)
		})
		expect(document.querySelector('[data-testid="toast-success"]')).toBeNull()
		expect(document.querySelector('[data-testid="toast-error"]')).not.toBeNull()
	})

	it('a região anunciada existe antes do toast e é uma só', () => {
		const viewport = document.querySelector('[data-toast-viewport]')!
		expect(viewport.getAttribute('aria-live')).toBe('polite')
		fire()
		expect(viewport.textContent).toContain('Falhou')
		expect(viewport.querySelector('[role="alert"], [role="status"], [aria-live]')).toBeNull()
	})
})
