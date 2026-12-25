import { formatMoney, minorUnitDigits } from '@/utils/money'

const plain = (text: string) => text.replace(/\s/g, ' ')

it('mostra o valor na moeda e no idioma, também em moeda sem centavos', () => {
	expect(plain(formatMoney(1990, 'brl', 'pt'))).toBe('R$ 19,90')
	expect(plain(formatMoney(1990, 'usd', 'en'))).toBe('$19.90')
	expect(plain(formatMoney(1990, 'jpy', 'en'))).toBe('¥1,990')
	expect(minorUnitDigits('jpy')).toBe(0)
})
