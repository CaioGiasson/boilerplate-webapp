import * as React from 'react'

const subscribe = () => () => undefined

/** `false` no servidor e na hidratação, `true` depois: para ler cookie, `localStorage` ou `document` no render. */
export function useHydrated(): boolean {
	return React.useSyncExternalStore(
		subscribe,
		() => true,
		() => false
	)
}
