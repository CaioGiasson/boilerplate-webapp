import { AVATAR_COLORS, avatarColor, getInitials } from '@/utils/initials'

describe('getInitials', () => {
	it.each([
		['Ana Souza', 'AS'],
		['Ana Maria de Souza', 'AS'],
		['ana', 'A'],
		['Érico Ângelo', 'ÉÂ'],
		['E\u0301rico', 'É'],
		['maria_silva', 'MS'],
		['joao.lima-2', 'J2'],
		['🎉 Ana 🎉 Souza', 'AS'],
		['Ana Souza ❤️', 'AS'],
		['☀️ Ana', 'A'],
		['❤️', '❤️'],
		['👩‍💻', '👩‍💻'],
		['🇧🇷 🎉', '🇧🇷'],
		['李 小龍', '李小'],
		['ßeta', 'S'],
		['  ', ''],
		['...', ''],
		['', ''],
	])('%s → %s', (name, expected) => {
		expect(getInitials(name)).toBe(expected)
	})
})

describe('avatarColor', () => {
	it('a mesma semente tem sempre a mesma cor', () => {
		expect(avatarColor('665f1c2ab1')).toBe(avatarColor('665f1c2ab1'))
	})

	it('ids seguidos usam todas as cores', () => {
		const used = new Set(Array.from({ length: 200 }, (_, i) => avatarColor(`665f1c2ab1c2d3e4f5a6${1000 + i}`)))
		expect(used.size).toBe(AVATAR_COLORS.length)
	})

	it.each(AVATAR_COLORS)('%s tem contraste de 4,5:1 com o texto branco', (color) => {
		const [r, g, b] = color.match(/[0-9a-f]{2}(?=[0-9a-f]*\])/g)!.map((hex) => {
			const channel = parseInt(hex, 16) / 255
			return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
		})
		expect(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)).toBeGreaterThanOrEqual(4.5)
	})
})
