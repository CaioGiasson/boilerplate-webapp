export const FINE_POINTER_HOVER_MEDIA = '(hover: hover) and (pointer: fine)'

export function matchesFinePointerHover(matchMedia: (query: string) => Pick<MediaQueryList, 'matches'>) {
	return matchMedia(FINE_POINTER_HOVER_MEDIA).matches
}

/** Menu, select ou toast: ficam no `body`, fora do modal que está por baixo, e tocar neles não o fecha. */
export function isPortaledLayerEventTarget(target: EventTarget | null) {
	return (
		target instanceof Element &&
		Boolean(
			target.closest(
				'[role="menu"], [data-radix-menu-content], [data-radix-popper-content-wrapper], [data-toast-viewport]'
			)
		)
	)
}
