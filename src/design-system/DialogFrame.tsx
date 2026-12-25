'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useKeyboardInset } from '@/hooks/useKeyboardInset'
import { cn } from '@/lib/utils'
import { isPortaledLayerEventTarget } from '@/utils/pointerHover'

type DialogFrameProps = {
	open: boolean
	onOpenChange: (open: boolean) => void
	/** Sem isto, o `aria-describedby` do Radix apontaria para um elemento que não existe. */
	hasDescription?: boolean
	className?: string
	children: React.ReactNode
	'data-testid'?: string
}

/**
 * Moldura dos diálogos do design system (uso interno): no centro da tela e, abaixo de 640 px, em folha inferior.
 * Quando o teclado virtual abre, ela sobe e encolhe para caber no espaço que sobrou.
 */
export function DialogFrame({
	open,
	onOpenChange,
	hasDescription = false,
	className,
	children,
	'data-testid': testId,
}: DialogFrameProps) {
	const keyboardInset = useKeyboardInset(open)
	const contentRef = React.useRef<HTMLDivElement>(null)
	const openerRef = React.useRef<Element | null>(null)

	React.useEffect(() => {
		// O navegador rolou até o campo antes de a moldura encolher: o campo pode ter ficado escondido de novo.
		const focused = document.activeElement
		if (keyboardInset > 0 && contentRef.current?.contains(focused)) focused?.scrollIntoView({ block: 'nearest' })
	}, [keyboardInset])

	const ignorePortaledLayer = (event: { target: EventTarget | null; preventDefault: () => void }) => {
		if (isPortaledLayerEventTarget(event.target)) {
			event.preventDefault()
		}
	}

	return (
		<DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
			<DialogPrimitive.Portal>
				<DialogPrimitive.Overlay className="fixed inset-0 z-overlay bg-black/50" />
				<DialogPrimitive.Content
					ref={contentRef}
					data-testid={testId}
					{...(hasDescription ? {} : { 'aria-describedby': undefined })}
					// Sem `Dialog.Trigger`, o Radix não sabe para onde devolver o foco, e ele se perderia no `body`.
					onOpenAutoFocus={() => {
						openerRef.current = document.activeElement
					}}
					onCloseAutoFocus={(event) => {
						event.preventDefault()
						if (openerRef.current instanceof HTMLElement) openerRef.current.focus()
					}}
					onInteractOutside={ignorePortaledLayer}
					onPointerDownOutside={ignorePortaledLayer}
					style={{ '--keyboard-inset': `${keyboardInset}px` } as React.CSSProperties}
					className={cn(
						'fixed top-[calc(50%-var(--keyboard-inset)/2)] left-1/2 z-overlay flex max-h-[calc(100%-1.5rem-var(--keyboard-inset))] w-[calc(100%-1.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
						'overflow-hidden rounded-lg border border-border bg-background shadow-xl outline-none',
						className,
						'max-sm:top-auto max-sm:bottom-(--keyboard-inset) max-sm:left-0 max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0',
						'max-sm:max-h-[calc(100%-2rem-env(safe-area-inset-top)-var(--keyboard-inset))] max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0',
						'max-sm:motion-safe:animate-sheet-up',
						keyboardInset === 0 && 'max-sm:pb-[env(safe-area-inset-bottom)]'
					)}
				>
					{children}
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	)
}
