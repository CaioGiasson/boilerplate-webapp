'use client'

import * as React from 'react'
import { AvatarFallback, AvatarImage, AvatarRoot } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'
import { avatarColor, getInitials } from '@/utils/initials'

/** Com foto, espera um pouco antes das iniciais, para elas não piscarem enquanto a foto carrega. */
const FALLBACK_DELAY_MS = 300

export type AvatarProps = {
	src?: string | null
	alt?: string
	/** De onde saem as iniciais, mostradas sem foto ou quando ela falha. Vale o primeiro que tiver iniciais. */
	names?: (string | null | undefined)[]
	/** Define a cor das iniciais. Use o id da pessoa, para a cor não mudar com o nome. */
	colorSeed?: string
	/** Mostrado quando não há iniciais. */
	fallback?: React.ReactNode
	className?: string
}

export function Avatar({ src, alt = '', names = [], colorSeed, fallback, className }: AvatarProps) {
	const initials = names.map((name) => getInitials(name ?? '')).find(Boolean)

	return (
		// A `key` recomeça a espera a cada foto; sem ela, as iniciais piscam na troca de uma foto por outra.
		<AvatarRoot key={src ?? ''} className={cn('@container', className)}>
			{src ? <AvatarImage src={src} alt={alt} className="object-cover" /> : null}
			<AvatarFallback
				delayMs={src ? FALLBACK_DELAY_MS : undefined}
				className={initials ? avatarColor(colorSeed ?? initials) : undefined}
			>
				{initials ? (
					<span
						role={alt ? 'img' : undefined}
						aria-label={alt || undefined}
						aria-hidden={alt ? undefined : true}
						className="text-[40cqw] leading-none font-semibold text-white select-none"
					>
						{initials}
					</span>
				) : (
					fallback
				)}
			</AvatarFallback>
		</AvatarRoot>
	)
}
