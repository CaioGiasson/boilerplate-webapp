import type { AiVendorConfig, AiVendorName } from '@/config/env'

/** Configuração de fornecedor para teste: toda função usa `modelo-geral`, salvo as informadas em `models`. */
export function vendorConfig(name: AiVendorName, models: Partial<AiVendorConfig['models']> = {}): AiVendorConfig {
	const general = 'modelo-geral'
	return {
		name,
		apiKey: 'key',
		timeoutMs: 1000,
		models: { generateText: general, summarize: general, generateTitle: general, classify: general, ...models },
	}
}
