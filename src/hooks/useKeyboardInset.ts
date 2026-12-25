import * as React from 'react'

/** Menos que isto é a barra do navegador aparecendo ou sumindo, não um teclado. */
const MIN_KEYBOARD_PX = 80

/**
 * Quanto o teclado virtual cobre da página, em px. Com ele aberto, a página continua do mesmo tamanho: só o
 * `visualViewport` diz o que sobrou à vista. No computador é sempre 0.
 */
export function useKeyboardInset(enabled: boolean): number {
	const [inset, setInset] = React.useState(0)

	React.useEffect(() => {
		const viewport = window.visualViewport
		if (!enabled || !viewport) return

		const measure = () => {
			// Com zoom de pinça, o que falta é por causa do zoom.
			const covered = viewport.scale > 1 ? 0 : window.innerHeight - viewport.height - viewport.offsetTop
			setInset(covered >= MIN_KEYBOARD_PX ? Math.round(covered) : 0)
		}
		measure()
		viewport.addEventListener('resize', measure)
		viewport.addEventListener('scroll', measure)

		return () => {
			viewport.removeEventListener('resize', measure)
			viewport.removeEventListener('scroll', measure)
			setInset(0)
		}
	}, [enabled])

	return inset
}
