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
})
