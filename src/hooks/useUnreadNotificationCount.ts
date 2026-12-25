import * as React from 'react'
import { listNotificationsRequest } from '@/lib/notifications-client'

export const UNREAD_POLL_MS = 60_000

/**
 * Contador do sino. Consulta ao montar, a cada minuto e ao voltar para a aba; só enquanto `enabled`
 * (logado, fora de aba oculta). Falha de rede mantém o último valor, sem tela de erro.
 */
export function useUnreadNotificationCount(enabled: boolean): { count: number; refresh: () => Promise<void> } {
	const [count, setCount] = React.useState(0)

	const refresh = React.useCallback(
		() =>
			listNotificationsRequest({ limit: 1 }).then(
				(page) => setCount(page.unreadCount),
				() => undefined // Mantém o contador anterior.
			),
		[]
	)

	React.useEffect(() => {
		if (!enabled) return

		void refresh()
		const intervalId = window.setInterval(() => {
			if (document.visibilityState === 'visible') void refresh()
		}, UNREAD_POLL_MS)
		const onVisible = () => {
			if (document.visibilityState === 'visible') void refresh()
		}
		document.addEventListener('visibilitychange', onVisible)

		return () => {
			setCount(0)
			window.clearInterval(intervalId)
			document.removeEventListener('visibilitychange', onVisible)
		}
	}, [enabled, refresh])

	return { count, refresh }
}
