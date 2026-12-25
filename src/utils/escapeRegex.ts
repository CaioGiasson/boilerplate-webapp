/**
 * No MongoDB o Prisma traduz `contains`, `startsWith` e `endsWith` para regex sem escapar o texto. Passe por aqui todo
 * texto digitado que vá num desses filtros: sem isso, `.*` casa com tudo e uma expressão cara trava a busca.
 */
export function escapeRegex(text: string): string {
	return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')
}
