import { clsx, type ClassValue } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/** As camadas de `globals.css` são nomes nossos: sem isto, `z-menu` e `z-tooltip` ficariam os dois. */
const twMerge = extendTailwindMerge({
	extend: { classGroups: { z: [{ z: ['overlay', 'menu', 'tooltip', 'toast', 'app-update', 'app-error'] }] } },
})

export function cn(...inputs: ClassValue[]): string {
	return twMerge(clsx(inputs))
}
