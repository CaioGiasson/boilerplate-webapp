/**
 * @jest-environment jsdom
 */
import { act, useEffect } from 'react'
import { useRequest } from '@/hooks/useRequest'
import { renderInJsdom } from '../helpers/renderInJsdom'

type Pending = { resolve: (value: string) => void; reject: () => void }

function deferredLoad() {
	const pending: Pending[] = []
	const load = () => new Promise<string>((resolve, reject) => pending.push({ resolve, reject }))
	return { load, pending }
}

type Request = ReturnType<typeof useRequest<string>>
let request: Request
const onRequest = (current: Request) => (request = current)

function Probe({ load }: { load: () => Promise<string> }) {
	const current = useRequest(load)
	useEffect(() => void onRequest(current))
	return null
}

const state = () => ({ data: request.data, loading: request.loading, failed: request.failed })

describe('useRequest', () => {
	it('mantém os dados enquanto busca de novo, e volta de uma falha', async () => {
		const { load, pending } = deferredLoad()
		const { unmount } = renderInJsdom(<Probe load={load} />)
		expect(state()).toEqual({ data: null, loading: true, failed: false })

		await act(async () => pending[0].resolve('a'))
		expect(state()).toEqual({ data: 'a', loading: false, failed: false })

		act(() => request.reload())
		expect(state()).toEqual({ data: 'a', loading: true, failed: false })
		await act(async () => pending[1].reject())
		expect(state()).toEqual({ data: 'a', loading: false, failed: true })

		act(() => request.reload())
		expect(state()).toEqual({ data: 'a', loading: true, failed: false })
		await act(async () => pending[2].resolve('b'))
		expect(state()).toEqual({ data: 'b', loading: false, failed: false })
		unmount()
	})

	it('descarta a resposta de uma busca que já foi trocada', async () => {
		const first = deferredLoad()
		const second = deferredLoad()
		const { root, unmount } = renderInJsdom(<Probe load={first.load} />)
		act(() => root.render(<Probe load={second.load} />))

		await act(async () => second.pending[0].resolve('nova'))
		await act(async () => first.pending[0].resolve('antiga'))
		expect(state()).toEqual({ data: 'nova', loading: false, failed: false })
		unmount()
	})
})
