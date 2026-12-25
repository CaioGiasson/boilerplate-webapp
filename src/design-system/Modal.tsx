'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { DialogFrame } from '@/design-system/DialogFrame'

export type ModalSize = 'sm' | 'md' | 'lg'

export type ModalProps = {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	description?: string
	/** Rótulo (leitores de tela) do botão X. */
	closeLabel: string
	children?: React.ReactNode
	/** Rodapé com as ações (ex.: Cancelar / Confirmar). */
	footer?: React.ReactNode
	size?: ModalSize
	'data-testid'?: string
}

const SIZE_CLASS: Record<ModalSize, string> = {
	sm: 'max-w-sm',
	md: 'max-w-lg',
	lg: 'max-w-2xl',
}

/**
 * Diálogo modal acessível (Radix): foco preso, Escape e clique fora fecham, rolagem do fundo travada.
 * No celular vira uma folha inferior, que sobe com o teclado virtual. Controlado: quem abre é `open`/`onOpenChange`. Menus (select, dropdown) e toasts por cima dele
 * não contam como "clique fora".
 */
export function Modal({
	open,
	onOpenChange,
	title,
	description,
	closeLabel,
	children,
	footer,
	size = 'md',
	'data-testid': testId,
}: ModalProps) {
	return (
		<DialogFrame
			open={open}
			onOpenChange={onOpenChange}
			hasDescription={Boolean(description)}
			className={SIZE_CLASS[size]}
			data-testid={testId}
		>
			<div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
				<div className="min-w-0">
					<DialogPrimitive.Title className="text-sm font-medium">{title}</DialogPrimitive.Title>
					{description ? (
						<DialogPrimitive.Description className="mt-0.5 text-sm text-muted-foreground">
							{description}
						</DialogPrimitive.Description>
					) : null}
				</div>
				<DialogPrimitive.Close className="touch-target relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
					<X className="size-4" aria-hidden />
					<span className="sr-only">{closeLabel}</span>
				</DialogPrimitive.Close>
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
			{footer ? <div className="flex justify-end gap-2 border-t border-border px-4 py-3">{footer}</div> : null}
		</DialogFrame>
	)
}
