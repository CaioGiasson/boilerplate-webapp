/** Valor na menor unidade da moeda (centavos) → texto. Moeda sem centavos, como o iene, não divide por 100. */
export function formatMoney(amountCents: number, currency: string, locale: string): string {
	const format = new Intl.NumberFormat(locale, { style: 'currency', currency })
	return format.format(amountCents / 10 ** minorUnitDigits(currency))
}

export function minorUnitDigits(currency: string): number {
	const { maximumFractionDigits } = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
	return maximumFractionDigits ?? 2
}
