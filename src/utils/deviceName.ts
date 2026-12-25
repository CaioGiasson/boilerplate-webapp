/** A ordem importa: quase todo navegador também se apresenta como Chrome e Safari. */
const BROWSERS: [RegExp, string][] = [
	[/\b(?:Edg|EdgA|EdgiOS)\//, 'Edge'],
	[/\b(?:OPR|OPT|OPiOS)\//, 'Opera'],
	[/\bSamsungBrowser\//, 'Samsung Internet'],
	[/\b(?:Firefox|FxiOS)\//, 'Firefox'],
	[/\b(?:Chrome|CriOS)\//, 'Chrome'],
	[/\bSafari\//, 'Safari'],
]

const SYSTEMS: [RegExp, string][] = [
	[/\biPhone\b/, 'iPhone'],
	[/\biPad\b/, 'iPad'],
	[/\bAndroid\b/, 'Android'],
	[/\bWindows\b/, 'Windows'],
	[/\bCrOS\b/, 'ChromeOS'],
	[/\bMacintosh\b/, 'macOS'],
	[/\bLinux\b/, 'Linux'],
]

const firstMatch = (list: [RegExp, string][], value: string) => list.find(([pattern]) => pattern.test(value))?.[1]

/**
 * Nome curto do aparelho para a lista de sessões, como `Chrome · Windows`. Só marcas conhecidas saem daqui,
 * então nada do que o cliente escreve no cabeçalho é guardado. Serve para reconhecer, não para identificar:
 * o Safari do iPad, por exemplo, se apresenta como Mac.
 */
export function describeDevice(userAgent: string | null | undefined): string | null {
	if (!userAgent) return null
	const parts = [firstMatch(BROWSERS, userAgent), firstMatch(SYSTEMS, userAgent)].filter(Boolean)
	return parts.length > 0 ? parts.join(' · ') : null
}
