import { APP_NAME } from '@/constants/app'

/**
 * Marca dos e-mails. Clientes de e-mail não leem CSS externo nem variáveis: as cores são hexadecimais e
 * repetem as de `src/design-system/styles/globals.css`.
 */
export const EMAIL_BRAND = {
	name: APP_NAME,
	/** Arquivo de `public/`, em PNG (vários clientes não mostram SVG nem WebP). `null` mostra só o nome. */
	logoPath: '/pwa-192.png' as string | null,
	colors: {
		background: '#f8fafc',
		card: '#ffffff',
		border: '#cbd5e1',
		text: '#0f172a',
		mutedText: '#475569',
		codeBackground: '#e2e8f0',
		button: '#2563eb',
		buttonText: '#f8fafc',
	},
} as const
