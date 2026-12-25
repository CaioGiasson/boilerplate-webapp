import * as React from 'react'

type Settled<T> = { load: () => Promise<T>; attempt: number; failed: boolean }

/**
 * Busca ao montar, quando `load` muda (passe um `useCallback`) e em `reload()`. Os dados anteriores ficam na tela
 * enquanto a nova busca não volta, e a resposta de uma busca já trocada é descartada.
 */
export function useRequest<T>(load: () => Promise<T>) {
	const [data, setData] = React.useState<T | null>(null)
	const [attempt, setAttempt] = React.useState(0)
	const [settled, setSettled] = React.useState<Settled<T> | null>(null)

	React.useEffect(() => {
		let cancelled = false
		load().then(
			(result) => {
				if (cancelled) return
				setData(result)
				setSettled({ load, attempt, failed: false })
			},
			() => {
				if (!cancelled) setSettled({ load, attempt, failed: true })
			}
		)
		return () => {
			cancelled = true
		}
	}, [load, attempt])

	const reload = React.useCallback(() => setAttempt((current) => current + 1), [])
	const loading = settled?.load !== load || settled.attempt !== attempt

	return { data, setData, loading, failed: !loading && settled.failed, reload }
}
