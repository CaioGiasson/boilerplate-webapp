import { existsSync, readFileSync } from 'node:fs'
import { EMAIL_BRAND } from '@/constants/emailBrand'
import { locales, type AppLocale } from '@/constants/texts'
import * as messages from '@/utils/emailMessages'
import { renderEmail, type RenderedEmail } from '@/utils/emailTemplate'

const appBaseUrl = 'https://app.example.test/'
const date = new Date('2026-01-31T15:04:00Z')

const challenge = (purpose: Parameters<typeof messages.buildEmailChallengeMail>[0]['purpose']) => (locale: AppLocale) =>
	messages.buildEmailChallengeMail({ appBaseUrl, locale, token: 'ab12cd34', purpose })

const MAILS: Record<string, (locale: AppLocale) => RenderedEmail> = {
	verify: challenge('verify'),
	change_old: challenge('change_old'),
	change_new: challenge('change_new'),
	password_reset: challenge('password_reset'),
	accountVerified: (locale) => messages.buildAccountVerifiedMail({ appBaseUrl, locale }),
	newLogin: (locale) => messages.buildNewLoginMail({ appBaseUrl, locale }),
	googleLinked: (locale) => messages.buildGoogleLinkedMail({ appBaseUrl, locale }),
	googleUnlinked: (locale) => messages.buildGoogleUnlinkedMail({ appBaseUrl, locale }),
	deletionRequested: (locale) =>
		messages.buildAccountDeletionQuarantineMail({ appBaseUrl, locale, requestedAt: date, deadlineAt: date }),
	deletionCancelled: (locale) =>
		messages.buildAccountDeletionCancelledMail({ appBaseUrl, locale, cancelledAt: date }),
}

describe('mensagens de e-mail', () => {
	describe.each(Object.entries(MAILS))('%s', (_name, build) => {
		it.each(locales)('sai em HTML e em texto, com a marca (%s)', (locale) => {
			const mail = build(locale)

			expect(mail.html).toContain(`<html lang="${locale}">`)
			expect(mail.html).toContain('src="https://app.example.test/pwa-192.png"')
			expect(mail.html).not.toMatch(/undefined|\[object/)
			expect(mail.text).toContain(EMAIL_BRAND.name)
			expect(mail.text).not.toMatch(/<\w|undefined|\[object/)
		})

		it('muda de idioma no assunto e no corpo', () => {
			const mails = locales.map(build)
			expect(new Set(mails.map(({ subject }) => subject)).size).toBe(locales.length)
			expect(new Set(mails.map(({ text }) => text)).size).toBe(locales.length)
		})
	})

	it.each([
		['verify', '/pt/verify-email'],
		['change_old', '/pt/confirm-email-change'],
		['change_new', '/pt/confirm-email-change'],
		['password_reset', '/pt/reset-password'],
	])('%s leva o código e o link nas duas versões', (purpose, path) => {
		const { html, text } = MAILS[purpose]('pt')
		const link = `https://app.example.test${path}?token=ab12cd34`

		expect(text).toContain('\n\nAB12CD34\n\n')
		expect(text.match(/https?:\/\/\S+/)?.[0]).toBe(link)
		expect(html).toContain('>AB12CD34<')
		expect(html).toContain(`href="${link}"`)
	})

	it('escreve a data no formato do idioma', () => {
		expect(MAILS.deletionRequested('pt').text).toContain('31/01/2026')
		expect(MAILS.deletionRequested('en').text).toContain('1/31/26')
	})
})

describe('modelo de e-mail', () => {
	it('escapa todo valor no HTML e o mantém cru no texto', () => {
		const evil = `<img src=x onerror="a('b')">&`
		const { html, text } = renderEmail({
			appBaseUrl,
			locale: 'pt',
			subject: evil,
			title: evil,
			blocks: [
				{ type: 'text', value: evil },
				{ type: 'code', value: evil },
				{ type: 'note', value: evil },
				{ type: 'link', label: evil, url: `https://app.example.test/"><script>` },
				{ type: 'action', label: evil, url: `https://app.example.test/"><script>&b=2` },
			],
		})

		expect(html).not.toContain('<img src=x')
		expect(html).not.toContain('<script>')
		expect(html).not.toContain(`a('b')`)
		expect(html).toContain('href="https://app.example.test/&#34;&#62;&#60;script&#62;&#38;b=2"')
		expect(text).toContain(evil)
	})

	it('usa cores do tema claro e um logo que existe', () => {
		const theme = readFileSync('src/design-system/styles/globals.css', 'utf8').split('.dark')[0]
		const variables = {
			background: 'background',
			card: 'card',
			border: 'border',
			text: 'foreground',
			mutedText: 'muted-foreground',
			codeBackground: 'muted',
			button: 'primary',
			buttonText: 'primary-foreground',
		} satisfies Record<keyof typeof EMAIL_BRAND.colors, string>
		for (const [color, variable] of Object.entries(variables)) {
			expect(theme).toContain(`--${variable}: ${EMAIL_BRAND.colors[color as keyof typeof variables]};`)
		}
		expect(existsSync(`public${EMAIL_BRAND.logoPath}`)).toBe(true)
	})
})
