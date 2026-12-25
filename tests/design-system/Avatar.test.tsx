/**
 * @jest-environment jsdom
 */
import * as React from 'react'
import { act } from 'react'
import { Avatar } from '@/design-system/Avatar'
import { renderInJsdom } from '../helpers/renderInJsdom'

/** O jsdom não carrega imagens: cada teste decide quando a foto chega ou falha. */
class FakeImage extends EventTarget {
	static last: FakeImage
	src = ''
	complete = false
	naturalWidth = 0
	constructor() {
		super()
		FakeImage.last = this
	}
	finish(event: 'load' | 'error') {
		this.complete = true
		this.naturalWidth = event === 'load' ? 100 : 0
		act(() => void this.dispatchEvent(new Event(event)))
	}
}

const originalImage = window.Image
let view: ReturnType<typeof renderInJsdom>
const render = (element: React.ReactElement) => {
	view = renderInJsdom(element)
}
const rerender = (element: React.ReactElement) => act(() => view.root.render(element))
const text = () => view.container.textContent
const wait = (ms: number) => act(() => void jest.advanceTimersByTime(ms))
const avatar = (src: string | null) => <Avatar src={src} names={['Ana Souza']} colorSeed="1" />

beforeEach(() => {
	jest.useFakeTimers()
	window.Image = FakeImage as unknown as typeof window.Image
})

afterEach(() => {
	view.unmount()
	jest.useRealTimers()
	window.Image = originalImage
})

it('sem foto, mostra as iniciais na hora', () => {
	render(avatar(null))
	expect(text()).toBe('AS')
})

it('foto que falha dá lugar às iniciais', () => {
	render(avatar('/a.webp'))
	expect(text()).toBe('')
	FakeImage.last.finish('error')
	wait(300)
	expect(text()).toBe('AS')
})

it('trocar de foto não pisca as iniciais', () => {
	render(avatar('/a.webp'))
	FakeImage.last.finish('load')
	wait(1000)
	rerender(avatar('/b.webp'))
	expect(text()).toBe('')
	FakeImage.last.finish('load')
	expect(view.container.querySelector('img')?.getAttribute('src')).toBe('/b.webp')
})

it('foto removida logo depois de abrir mostra as iniciais', () => {
	render(avatar('/a.webp'))
	rerender(avatar(null))
	expect(text()).toBe('AS')
})

it('usa o primeiro nome que tem iniciais, e o fallback quando nenhum tem', () => {
	render(<Avatar names={['...', 'marina']} fallback="ícone" />)
	expect(text()).toBe('M')
	rerender(<Avatar names={[null, ' ']} fallback="ícone" />)
	expect(text()).toBe('ícone')
})
