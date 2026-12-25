/**
 * @jest-environment jsdom
 */
import { act } from 'react'
import { UploadList, type UploadListItem } from '@/design-system/UploadList'
import { renderInJsdom } from '../helpers/renderInJsdom'

const onRemove = jest.fn()
const onRetry = jest.fn()

function render(items: UploadListItem[]) {
	return renderInJsdom(
		<UploadList
			items={items}
			label="Envios"
			waitingLabel="Na fila"
			doneLabel="Enviado"
			removeLabel={(name) => `Remover ${name}`}
			retryLabel={(name) => `Repetir ${name}`}
			onRemove={onRemove}
			onRetry={onRetry}
		/>
	)
}

it('mostra o andamento de cada arquivo e só oferece repetir o que falhou', () => {
	const { container, unmount } = render([
		{ id: 1, name: 'a', status: 'waiting', progress: 0 },
		{ id: 2, name: 'b', status: 'uploading', progress: 0.426 },
		{ id: 3, name: 'c', status: 'done', progress: 1 },
		{ id: 4, name: 'd', status: 'failed', progress: 0.5, errorMessage: 'Sem espaço' },
	])
	const bars = container.querySelectorAll('[role="progressbar"]')
	expect(bars).toHaveLength(1)
	expect(bars[0].getAttribute('aria-valuenow')).toBe('43')
	expect(container.querySelector('[role="alert"]')?.textContent).toBe('d: Sem espaço')
	expect(
		[...container.querySelectorAll('[aria-label^="Repetir"]')].map(
			(b) => b.ariaLabel ?? b.getAttribute('aria-label')
		)
	).toEqual(['Repetir d'])
	expect(container.querySelector('[role="status"]')?.textContent).toBe('c: Enviado')
	expect(container.textContent).toContain('Na fila')
	expect(container.textContent).toContain('Enviado')
	unmount()
})

it('remover e repetir passam o id e deixam o foco na lista', () => {
	const { container, unmount } = render([{ id: 7, name: 'd', status: 'failed', progress: 0 }])
	const click = (label: string) => {
		const button = container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
		button.focus()
		act(() => button.click())
		expect(document.activeElement).toBe(container.querySelector('ul'))
	}
	click('Repetir d')
	click('Remover d')
	expect(onRetry).toHaveBeenCalledWith(7)
	expect(onRemove).toHaveBeenCalledWith(7)
	unmount()
})
