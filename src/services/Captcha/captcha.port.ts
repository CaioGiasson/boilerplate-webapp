/** Formulários protegidos. O nome vai junto do token: o de um formulário não vale em outro. */
export type CaptchaAction = 'login' | 'register' | 'account-recovery'

/** Verificação contra robôs. Adaptador atual: Cloudflare Turnstile. */
export type CaptchaPort = {
	isEnabled(): boolean
	/** `false` quando o token não vale. Lança quando não dá para saber: serviço fora do ar ou chave errada. */
	verify(token: string, action: CaptchaAction): Promise<boolean>
}
