/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import { renderInJsdom } from '../helpers/renderInJsdom'

type FakeViewport = EventTarget & { height: number; offsetTop: number; scale: number }

let viewport: FakeViewport

beforeEach(() => {
	window.innerHeight = 800
	viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0, scale: 1 })
	Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true })
})

function Probe({ enabled }: { enabled: boolean }) {
	return <output>{useKeyboardInset(enabled)}</output>
}

function change(values: Partial<Pick<FakeViewport, 'height' | 'offsetTop' | 'scale'>>, event = 'resize') {
	act(() => {
		Object.assign(viewport, values)
		viewport.dispatchEvent(new Event(event))
	})
}

describe('useKeyboardInset', () => {
	it('mede o teclado que cobre a página e volta a zero quando ele fecha', () => {
		const { container, unmount } = renderInJsdom(<Probe enabled />)
		expect(container.textContent).toBe('0')

		change({ height: 500 })
		expect(container.textContent).toBe('300')
		change({ offsetTop: 100 }, 'scroll')
		expect(container.textContent).toBe('200')
		change({ height: 800, offsetTop: 0 })
		expect(container.textContent).toBe('0')
		unmount()
	})

	it('ignora a barra do navegador, o zoom de pinça e quando está desligado', () => {
		const { container, root, unmount } = renderInJsdom(<Probe enabled />)
		change({ height: 740 })
		expect(container.textContent).toBe('0')
		change({ height: 400, scale: 2 })
		expect(container.textContent).toBe('0')

		change({ height: 500, scale: 1 })
		act(() => root.render(<Probe enabled={false} />))
		expect(container.textContent).toBe('0')
		unmount()
	})

	it('sem visualViewport (navegador antigo) fica em zero', () => {
		Object.defineProperty(window, 'visualViewport', { value: null, configurable: true })
		const { container, unmount } = renderInJsdom(<Probe enabled />)
		expect(container.textContent).toBe('0')
		unmount()
	})
})
