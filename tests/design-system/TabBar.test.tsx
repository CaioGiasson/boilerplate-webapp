/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { TabBar, TabBarItem } from '@/design-system/TabBar'
import { renderInJsdom } from '../helpers/renderInJsdom'

describe('TabBar', () => {
	it('é uma navegação com nome e marca só o destino aberto', () => {
		const { container, unmount } = renderInJsdom(
			<TabBar label="Principal" className="md:hidden">
				<TabBarItem asChild active>
					<a href="#a">Início</a>
				</TabBarItem>
				<TabBarItem asChild>
					<a href="#b">Perfil</a>
				</TabBarItem>
			</TabBar>
		)
		const nav = container.querySelector('nav')
		const [home, profile] = Array.from(container.querySelectorAll('a'))

		expect(nav?.getAttribute('aria-label')).toBe('Principal')
		expect(nav?.className).toContain('md:hidden')
		expect(home.getAttribute('aria-current')).toBe('page')
		expect(profile.hasAttribute('aria-current')).toBe(false)
		// O atributo `type` é só do botão.
		expect(home.hasAttribute('type')).toBe(false)
		unmount()
	})

	it('sem asChild é um botão que não envia formulário', () => {
		const onClick = jest.fn()
		const { container, unmount } = renderInJsdom(<TabBarItem onClick={onClick}>Menu</TabBarItem>)
		const button = container.querySelector('button') as HTMLButtonElement

		act(() => button.click())
		expect(button.type).toBe('button')
		expect(onClick).toHaveBeenCalledTimes(1)
		unmount()
	})
})
