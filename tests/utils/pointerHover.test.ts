/**
 * @jest-environment jsdom
 */
import { FINE_POINTER_HOVER_MEDIA, isPortaledLayerEventTarget, matchesFinePointerHover } from '@/utils/pointerHover'

describe('pointerHover', () => {
	it('detecta hover confiável só com hover e ponteiro fino', () => {
		expect(matchesFinePointerHover(() => ({ matches: true }))).toBe(true)
		expect(matchesFinePointerHover((query) => ({ matches: query === FINE_POINTER_HOVER_MEDIA }))).toBe(true)
		expect(matchesFinePointerHover(() => ({ matches: false }))).toBe(false)
	})

	it('reconhece o toast, que fica por cima do modal', () => {
		document.body.innerHTML = '<div data-toast-viewport><button></button></div>'
		expect(isPortaledLayerEventTarget(document.querySelector('button'))).toBe(true)
	})

	it('reconhece alvo dentro de um menu portaled', () => {
		const menu = document.createElement('div')
		menu.setAttribute('role', 'menu')
		const item = document.createElement('div')
		menu.appendChild(item)
		document.body.appendChild(menu)

		expect(isPortaledLayerEventTarget(item)).toBe(true)
		expect(isPortaledLayerEventTarget(document.body)).toBe(false)

		menu.remove()
	})
})
