/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { ConfirmActionButton } from '@/design-system/ConfirmActionButton'
import { renderInJsdom } from '../helpers/renderInJsdom'

function click(container: HTMLElement) {
	act(() => {
		container.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
	})
}

describe('ConfirmActionButton', () => {
	it('arma no primeiro clique e confirma no segundo', () => {
		const onConfirm = jest.fn()
		const { container, unmount } = renderInJsdom(
			<ConfirmActionButton idleLabel="Excluir" confirmLabel="Confirmar" onConfirm={onConfirm} />
		)

		click(container)
		expect(onConfirm).not.toHaveBeenCalled()
		expect(container.textContent).toBe('Confirmar')
		click(container)
		expect(onConfirm).toHaveBeenCalledTimes(1)
		unmount()
	})

	it('mantém os dois passos quando um gatilho asChild injeta onClick', () => {
		const onConfirm = jest.fn()
		const { container, unmount } = renderInJsdom(
			<Slot onClick={jest.fn()}>
				<ConfirmActionButton idleLabel="Excluir" confirmLabel="Confirmar" onConfirm={onConfirm} />
			</Slot>
		)

		click(container)
		click(container)
		expect(onConfirm).toHaveBeenCalledTimes(1)
		unmount()
	})

	it('a troca do alvo (`resetKey`) desarma', () => {
		const button = (id: string) => (
			<ConfirmActionButton idleLabel="Excluir" confirmLabel="Confirmar" onConfirm={jest.fn()} resetKey={id} />
		)
		const { container, root, unmount } = renderInJsdom(button('a'))
		click(container)
		expect(container.textContent).toBe('Confirmar')

		act(() => root.render(button('b')))
		expect(container.textContent).toBe('Excluir')
		unmount()
	})

	it('controlado: avisa na troca do alvo, e não quando só o callback muda', () => {
		const onArmedChange = jest.fn()
		const button = (id: string) => (
			<ConfirmActionButton
				idleLabel="Excluir"
				confirmLabel="Confirmar"
				onConfirm={jest.fn()}
				armed
				onArmedChange={(armed) => onArmedChange(armed)}
				resetKey={id}
			/>
		)
		const { root, unmount } = renderInJsdom(button('a'))
		onArmedChange.mockClear()

		act(() => root.render(button('a')))
		expect(onArmedChange).not.toHaveBeenCalled()
		act(() => root.render(button('b')))
		expect(onArmedChange.mock.calls).toEqual([[false]])
		unmount()
	})
})
