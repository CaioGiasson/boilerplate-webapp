/**
 * @jest-environment jsdom
 */
import { StrictMode, act } from 'react'
import { FileUploader } from '@/components/files/FileUploader'
import { ApiClientError } from '@/lib/api-error'
import { renderInJsdom } from '../../helpers/renderInJsdom'

const uploadFile = jest.fn()
jest.mock('next-intl', () => ({
	useTranslations: (scope: string) => (key: string) => `${scope}.${key}`,
}))
jest.mock('@/lib/files-client', () => ({ uploadFile: (...args: unknown[]) => uploadFile(...args) }))

async function choose(container: HTMLElement, ...names: string[]) {
	const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
	Object.defineProperty(input, 'files', { configurable: true, value: names.map((name) => new File(['x'], name)) })
	await act(async () => {
		input.dispatchEvent(new Event('change', { bubbles: true }))
	})
}

it('entrega cada arquivo publicado e explica a falha pelo código', async () => {
	const onUploaded = jest.fn()
	uploadFile.mockImplementation(async (file: File) => {
		if (file.name === 'cheio.pdf') throw new ApiClientError('x', 'STORAGE_QUOTA_EXCEEDED', 'unauthorized', 403)
		if (file.name === 'errado.pdf') throw new ApiClientError('x', 'UPLOAD_REJECTED', 'generic', 400)
		if (file.name === 'rede.pdf') throw new ApiClientError('x', 'NETWORK', 'network')
		return { id: file.name }
	})
	const { container, unmount } = renderInJsdom(
		<StrictMode>
			<FileUploader onUploaded={onUploaded} />
		</StrictMode>
	)
	await choose(container, 'cheio.pdf', 'errado.pdf', 'rede.pdf', 'bom.pdf')

	expect([...container.querySelectorAll('[role="alert"]')].map((alert) => alert.textContent)).toEqual([
		'cheio.pdf: files.quotaExceeded',
		'errado.pdf: files.rejected',
		'rede.pdf: apiError.network',
	])
	expect(onUploaded.mock.calls).toEqual([[{ id: 'bom.pdf' }]])
	unmount()
})

it('sair da tela cancela o envio em andamento', async () => {
	uploadFile.mockReturnValue(new Promise(() => undefined))
	const { container, unmount } = renderInJsdom(<FileUploader onUploaded={jest.fn()} />)
	await choose(container, 'a.pdf')
	const { signal } = uploadFile.mock.lastCall![1] as { signal: AbortSignal }
	expect(signal.aborted).toBe(false)
	unmount()
	expect(signal.aborted).toBe(true)
})
