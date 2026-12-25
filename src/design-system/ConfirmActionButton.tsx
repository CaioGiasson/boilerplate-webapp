'use client'

import * as React from 'react'
import { Button, type ButtonProps } from '@/design-system/Button'
import { cn } from '@/lib/utils'

export type ConfirmActionButtonProps = Omit<ButtonProps, 'onClick' | 'children' | 'variant'> & {
	idleLabel: React.ReactNode
	confirmLabel: React.ReactNode
	onConfirm: () => void
	/**
	 * When false, the first click calls `onConfirm` immediately.
	 * When true (default), the first click arms the button and the second confirms.
	 */
	requireConfirmation?: boolean
	/** Controlled armed state. */
	armed?: boolean
	onArmedChange?: (armed: boolean) => void
	/** Resets armed state when this value changes. */
	resetKey?: string | number
	idleClassName?: string
	confirmClassName?: string
	shakeClassName?: string
}

/**
 * Two-step confirmation button (idle → armed/destructive → confirm).
 * Used for “close without saving” and “delete this image?” patterns.
 */
export function ConfirmActionButton({
	idleLabel,
	confirmLabel,
	onConfirm,
	requireConfirmation = true,
	armed: armedControlled,
	onArmedChange,
	resetKey,
	disabled,
	className,
	idleClassName,
	confirmClassName,
	shakeClassName = 'confirm-action-shake',
	type = 'button',
	size = 'sm',
	...rest
}: ConfirmActionButtonProps) {
	const [armedInternal, setArmedInternal] = React.useState(false)
	const isControlled = armedControlled !== undefined
	const armed = isControlled ? armedControlled : armedInternal

	const setArmed = React.useCallback(
		(next: boolean) => {
			if (!isControlled) setArmedInternal(next)
			onArmedChange?.(next)
		},
		[isControlled, onArmedChange]
	)

	const [armedFor, setArmedFor] = React.useState({ resetKey, requireConfirmation })
	if (armedFor.resetKey !== resetKey || armedFor.requireConfirmation !== requireConfirmation) {
		setArmedFor({ resetKey, requireConfirmation })
		setArmedInternal(false)
	}

	React.useEffect(() => {
		onArmedChange?.(false)
		// Só a troca do alvo desarma quem controla o estado; um `onArmedChange` novo não.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [resetKey, requireConfirmation])

	const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
		event.stopPropagation()
		if (disabled) return
		if (!requireConfirmation) {
			onConfirm()
			return
		}
		if (!armed) {
			setArmed(true)
			return
		}
		setArmed(false)
		onConfirm()
	}

	const showConfirm = requireConfirmation && armed

	return (
		<Button
			type={type}
			size={size}
			variant={showConfirm ? 'destructive' : 'ghost'}
			disabled={disabled}
			className={cn(
				'h-6 min-h-6 gap-1 px-2 text-xs [&_svg]:size-3',
				showConfirm
					? cn(shakeClassName, 'text-white hover:bg-destructive hover:text-white', confirmClassName)
					: cn('bg-transparent text-slate-900 hover:bg-white/80', idleClassName),
				className
			)}
			aria-label={
				typeof (showConfirm ? confirmLabel : idleLabel) === 'string'
					? String(showConfirm ? confirmLabel : idleLabel)
					: undefined
			}
			{...rest}
			onClick={handleClick}
		>
			{showConfirm ? confirmLabel : idleLabel}
		</Button>
	)
}
