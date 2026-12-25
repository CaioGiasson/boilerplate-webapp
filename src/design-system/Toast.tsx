'use client'

import * as React from 'react'
import { createPortal } from 'react-dom'
import { CircleAlert, CircleCheck, X, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { usePathname } from '@/i18n/navigation'
import { cn } from '@/lib/utils'
import { Icon } from '@/design-system/Icon'

export type ToastVariant = 'success' | 'error'

export type ToastProps = {
	title: string
	description?: string
	variant?: ToastVariant
	/** Fecha sozinho depois deste tempo, mostrado na barra. O ponteiro ou o foco em cima pausam os dois. */
	durationMs?: number
	onDismiss?: () => void
	className?: string
}

export type ToastMessage = {
	id: string
	title: string
	description?: string
	variant: ToastVariant
	exiting?: boolean
}

type ToastContextValue = {
	toast: (input: Omit<ToastMessage, 'id' | 'exiting'>) => void
}

const ToastContext = React.createContext<ToastContextValue | null>(null)
const TOAST_EXIT_MS = 200
/** Erro fica até ser fechado: quem não viu a mensagem não sabe que falhou. */
const TOAST_DURATION_MS: Record<ToastVariant, number | undefined> = { success: 6000, error: undefined }

const VARIANT: Record<ToastVariant, { icon: LucideIcon; borderClass: string; iconClass: string; barClass: string }> = {
	success: {
		icon: CircleCheck,
		borderClass: 'border-emerald-500/40',
		iconClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
		barClass: 'bg-emerald-500',
	},
	error: {
		icon: CircleAlert,
		borderClass: 'border-red-500/40',
		iconClass: 'bg-red-500/15 text-red-700 dark:text-red-300',
		barClass: 'bg-red-500',
	},
}

export function useToast(): ToastContextValue {
	const context = React.useContext(ToastContext)
	if (!context) {
		throw new Error('useToast must be used within ToastProvider')
	}
	return context
}

export function Toast({ title, description, variant = 'success', durationMs, onDismiss, className }: ToastProps) {
	const t = useTranslations('app')
	const { icon, borderClass, iconClass, barClass } = VARIANT[variant]

	return (
		<div
			className={cn(
				'group relative flex items-start gap-3 overflow-hidden rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg',
				borderClass,
				onDismiss && 'cursor-pointer',
				className
			)}
			data-testid={`toast-${variant}`}
			onClick={onDismiss}
		>
			<span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full', iconClass)}>
				<Icon icon={icon} className="size-5" />
			</span>
			<div className="min-w-0 flex-1 self-center break-words">
				<p className="text-sm font-medium">{title}</p>
				{description ? <p className="mt-0.5 text-sm text-muted-foreground">{description}</p> : null}
			</div>
			{onDismiss ? (
				<button
					type="button"
					className="touch-target relative shrink-0 cursor-pointer rounded-md p-1.5 text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
					aria-label={t('close')}
					data-testid="toast-dismiss"
					onClick={(event) => {
						event.stopPropagation()
						onDismiss()
					}}
				>
					<Icon icon={X} className="size-4" />
				</button>
			) : null}
			{durationMs ? (
				// A animação da barra é o próprio relógio: pausa, retoma e fecha com ela.
				<span
					aria-hidden
					data-testid="toast-progress"
					className={cn(
						'absolute inset-x-0 bottom-0 h-1 origin-left animate-toast-progress motion-reduce:opacity-0',
						'group-focus-within:[animation-play-state:paused] group-hover:[animation-play-state:paused]',
						barClass
					)}
					style={{ animationDuration: `${durationMs}ms` }}
					onAnimationEnd={onDismiss}
				/>
			) : null}
		</div>
	)
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
	const pathname = usePathname()
	const previousPathname = React.useRef(pathname)
	const [toasts, setToasts] = React.useState<ToastMessage[]>([])
	const [mounted, setMounted] = React.useState(false)

	React.useEffect(() => {
		setMounted(true)
	}, [])

	React.useEffect(() => {
		if (previousPathname.current === pathname) {
			return
		}
		previousPathname.current = pathname
		setToasts([])
	}, [pathname])

	const toast = React.useCallback((input: Omit<ToastMessage, 'id' | 'exiting'>) => {
		const id = crypto.randomUUID()
		setToasts((current) => [
			...current,
			{ id, title: input.title, description: input.description, variant: input.variant },
		])
	}, [])

	const dismiss = React.useCallback((id: string) => {
		setToasts((current) =>
			current.map((item) => (item.id === id && !item.exiting ? { ...item, exiting: true } : item))
		)
		window.setTimeout(() => {
			setToasts((current) => current.filter((item) => item.id !== id))
		}, TOAST_EXIT_MS)
	}, [])

	return (
		<ToastContext.Provider value={{ toast }}>
			{children}
			{mounted
				? createPortal(
						<div
							data-toast-viewport
							// Anuncia sucesso e erro uma vez só; `role="alert"` no item repetiria a leitura.
							// Fica na página antes do primeiro toast, senão o leitor de tela não o anuncia; e com
							// um modal aberto o Radix esconde tudo fora dele, menos `aria-live`.
							aria-live="polite"
							className="pointer-events-none fixed top-[calc(1rem+env(safe-area-inset-top))] right-4 left-4 z-toast mx-auto flex max-w-md flex-col gap-2"
						>
							{toasts.map((item) => (
								<Toast
									key={item.id}
									title={item.title}
									description={item.description}
									variant={item.variant}
									durationMs={TOAST_DURATION_MS[item.variant]}
									onDismiss={() => dismiss(item.id)}
									className={cn(
										'pointer-events-auto motion-reduce:animate-none',
										item.exiting ? 'animate-toast-slide-up' : 'animate-toast-slide-down'
									)}
								/>
							))}
						</div>,
						document.body
					)
				: null}
		</ToastContext.Provider>
	)
}
