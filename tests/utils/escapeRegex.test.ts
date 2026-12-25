import { escapeRegex } from '@/utils/escapeRegex'

describe('escapeRegex', () => {
	it('o texto passa a casar só com ele mesmo', () => {
		const text = 'a.*b+c?^$(x|y)[z]{2}\\'
		expect(new RegExp(`^${escapeRegex(text)}$`).test(text)).toBe(true)
		expect(new RegExp(escapeRegex('.*')).test('ada')).toBe(false)
	})

	it('não muda texto comum', () => {
		expect(escapeRegex('José_da-silva 2')).toBe('José_da-silva 2')
	})
})
