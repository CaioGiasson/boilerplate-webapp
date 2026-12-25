'use client'

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cn } from '@/lib/utils'

export type TabBarProps = Omit<React.ComponentProps<'nav'>, 'aria-label'> & {
	/** Nome da navegação (leitores de tela). */
	label: string
}

/**
 * Barra de abas do celular, com os destinos mais usados (até 5). Fica depois do conteúdo, numa coluna, e não por cima
 * dele: nada da página se esconde atrás. Quem usa decide em que largura ela aparece (ex.: `md:hidden`).
 */
export function TabBar({ label, className, children, ...props }: TabBarProps) {
	return (
		<nav
			aria-label={label}
			className={cn(
				'grid shrink-0 auto-cols-fr grid-flow-col border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]',
				className
			)}
			{...props}
		>
			{children}
		</nav>
	)
}

export type TabBarItemProps = React.ComponentProps<'button'> & {
	/** Destino aberto agora (`aria-current="page"`). */
	active?: boolean
	/** O filho vira a aba: use com um `Link`. Sem isto é um botão, para o que abre algo em vez de navegar. */
	asChild?: boolean
}

/** Aba: ícone em cima do texto, que é também o nome acessível. */
export function TabBarItem({ active = false, asChild = false, className, ...props }: TabBarItemProps) {
	const Comp = asChild ? Slot : 'button'

	return (
		<Comp
			{...(asChild ? {} : { type: 'button' as const })}
			{...(active ? { 'aria-current': 'page' as const } : {})}
			className={cn(
				'relative flex min-h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-1 px-1 text-[0.6875rem] leading-4 font-medium text-muted-foreground',
				'active:bg-muted dark:active:bg-border',
				'focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
				'aria-[current=page]:font-semibold aria-[current=page]:text-foreground',
				'aria-[current=page]:before:absolute aria-[current=page]:before:top-0 aria-[current=page]:before:h-0.5 aria-[current=page]:before:w-8 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-primary',
				'[&_svg]:size-5 [&_svg]:shrink-0',
				className
			)}
			{...props}
		/>
	)
}
