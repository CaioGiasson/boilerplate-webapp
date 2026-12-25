import * as React from 'react'

const POLL_MS = 3_000
const MAX_CHECKS = 10

/**
 * Repete `read` por meio minuto, até `onRead` devolver `true`. Uma falha não interrompe. Com `read` nulo, não faz nada.
 * As três funções precisam ser estáveis (`useCallback`): trocar uma recomeça a contagem.
 */
export function usePolling<T>(
	read: (() => Promise<T>) | null,
	onRead: (value: T) => boolean,
	onError: () => void
): void {
	React.useEffect(() => {
		if (!read) return
		let timer: ReturnType<typeof setTimeout> | undefined
		let cancelled = false

		const check = async (count: number) => {
			try {
				const value = await read()
				if (cancelled || onRead(value)) return
			} catch {
				if (cancelled) return
				onError()
			}
			if (count < MAX_CHECKS) timer = setTimeout(() => void check(count + 1), POLL_MS)
		}
		void check(1)
		return () => {
			cancelled = true
			clearTimeout(timer)
		}
	}, [read, onRead, onError])
}
