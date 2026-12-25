/** O primeiro caractere como a pessoa vê: emoji composto e letra com acento contam como um. */
function firstCharacter(text: string): string {
	// Firefox anterior ao 125 não tem `Intl.Segmenter`.
	if (typeof Intl.Segmenter !== 'function') return Array.from(text)[0] ?? ''
	return (
		new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)[Symbol.iterator]().next().value
			?.segment ?? ''
	)
}

/** Até 2 iniciais: primeira e última palavra. Só emoji devolve o primeiro; sem nada legível, texto vazio. */
export function getInitials(name: string): string {
	const text = name.normalize('NFC').trim()
	const words = text.split(/[^\p{L}\p{M}\p{N}]+/u).filter((word) => /[\p{L}\p{N}]/u.test(word))
	const picked = words.length > 1 ? [words[0], words[words.length - 1]] : words
	const initials = picked.map((word) => firstCharacter(firstCharacter(word).toUpperCase())).join('')

	if (initials) return initials
	return /^\p{Extended_Pictographic}|^\p{Regional_Indicator}/u.test(text) ? firstCharacter(text) : ''
}

/** Fundos com contraste de pelo menos 4,5:1 com o texto branco, no tema claro e no escuro. */
export const AVATAR_COLORS = [
	'bg-[#b91c1c]',
	'bg-[#b45309]',
	'bg-[#4d7c0f]',
	'bg-[#047857]',
	'bg-[#0f766e]',
	'bg-[#0369a1]',
	'bg-[#1d4ed8]',
	'bg-[#6d28d9]',
	'bg-[#a21caf]',
	'bg-[#be185d]',
] as const

/** Mesma semente, mesma cor. Use o id: nome e nickname mudam. */
export function avatarColor(seed: string): (typeof AVATAR_COLORS)[number] {
	let hash = 0
	for (const char of seed) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0
	return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}
