import { EMAIL_TEXTS, type PurchaseDetails } from '@/constants/emailTexts'
import type { ModeratedContentType } from '@/constants/moderation'
import type { AppLocale } from '@/constants/texts'
import { renderEmail, type RenderedEmail } from '@/utils/emailTemplate'
import type { EmailTokenPurpose } from '@/utils/emailToken'

type MailInput = { appBaseUrl: string; locale: AppLocale }

const CHALLENGES = {
	verify: { texts: 'verify', path: 'verify-email' },
	change_old: { texts: 'changeOld', path: 'confirm-email-change' },
	change_new: { texts: 'changeNew', path: 'confirm-email-change' },
	password_reset: { texts: 'passwordReset', path: 'reset-password' },
} as const satisfies Record<EmailTokenPurpose, { texts: string; path: string }>

/** E-mail com o código e o link de um desafio: confirmar conta, trocar e-mail ou redefinir senha. */
export function buildEmailChallengeMail(
	input: MailInput & { token: string; purpose: EmailTokenPurpose }
): RenderedEmail {
	const { appBaseUrl, locale, token, purpose } = input
	const challenge = CHALLENGES[purpose]
	const texts = EMAIL_TEXTS[locale][challenge.texts]

	return renderEmail({
		appBaseUrl,
		locale,
		subject: texts.subject,
		title: texts.title,
		blocks: [
			{ type: 'text', value: texts.intro },
			{ type: 'code', value: token.toUpperCase() },
			{
				type: 'action',
				label: texts.action,
				url: `${pageUrl(input, challenge.path)}?token=${encodeURIComponent(token)}`,
			},
			{ type: 'note', value: EMAIL_TEXTS[locale].codeHint },
			{ type: 'note', value: texts.note },
		],
	})
}

export function buildAccountVerifiedMail(input: MailInput): RenderedEmail {
	const texts = EMAIL_TEXTS[input.locale].accountVerified
	return renderEmail({
		...input,
		subject: texts.subject,
		title: texts.title,
		blocks: [
			{ type: 'text', value: texts.body },
			{ type: 'note', value: texts.note },
		],
	})
}

/** Sem IP, navegador nem outro dado pessoal. */
export function buildNewLoginMail(input: MailInput): RenderedEmail {
	return buildAccessNotice(input, EMAIL_TEXTS[input.locale].newLogin)
}

/** Aviso de que o Google passou a abrir a conta, no lugar do de novo acesso. */
export function buildGoogleLinkedMail(input: MailInput): RenderedEmail {
	return buildAccessNotice(input, EMAIL_TEXTS[input.locale].googleLinked)
}

/** Aviso de que o Google deixou de abrir a conta. */
export function buildGoogleUnlinkedMail(input: MailInput): RenderedEmail {
	return buildAccessNotice(input, EMAIL_TEXTS[input.locale].googleUnlinked)
}

function buildAccessNotice(input: MailInput, texts: (typeof EMAIL_TEXTS)[AppLocale]['newLogin']): RenderedEmail {
	return renderEmail({
		...input,
		subject: texts.subject,
		title: texts.title,
		blocks: [
			{ type: 'text', value: texts.body },
			{ type: 'text', value: texts.note },
			{ type: 'action', label: texts.action, url: pageUrl(input, 'profile') },
		],
	})
}

/** Decisão da moderação, para o dono do conteúdo. `appealToken` só vem quando ainda cabe recurso. */
export function buildModerationMail(
	input: MailInput & {
		notice: 'moderationRemoved' | 'moderationRestored' | 'moderationUpheld'
		contentType: ModeratedContentType
		reason: string
		appealToken?: string
	}
): RenderedEmail {
	const texts = EMAIL_TEXTS[input.locale][input.notice]
	const { howToAppeal, action } = EMAIL_TEXTS[input.locale].moderationRemoved
	return renderEmail({
		...input,
		subject: texts.subject,
		title: texts.title[input.contentType],
		blocks: [
			{ type: 'text', value: texts.body[input.contentType] },
			{ type: 'text', value: `${texts.reason} ${input.reason}` },
			...(input.appealToken
				? ([
						{ type: 'text', value: howToAppeal },
						{
							type: 'action',
							label: action,
							url: `${pageUrl(input, 'appeal')}?token=${encodeURIComponent(input.appealToken)}`,
						},
					] as const)
				: []),
		],
	})
}

export type PurchaseNotice =
	| 'subscriptionStarted'
	| 'subscriptionPaymentFailed'
	| 'subscriptionEnded'
	| 'purchasePaid'
	| 'purchaseFailed'
	| 'purchaseRefunded'
	| 'refundFailed'
	| 'disputeOpened'
	| 'disputeClosed'

/** Aviso sobre uma compra ou assinatura, para quem comprou ou para a administração. */
export function buildPurchaseMail(
	input: MailInput & { notice: PurchaseNotice; path: string; details: PurchaseDetails }
): RenderedEmail {
	const texts = EMAIL_TEXTS[input.locale][input.notice]
	return renderEmail({
		...input,
		subject: texts.subject,
		title: texts.title,
		blocks: [
			{ type: 'text', value: texts.body(input.details) },
			{ type: 'action', label: texts.action, url: pageUrl(input, input.path.slice(1)) },
		],
	})
}

/** Aviso de quarentena depois do pedido de exclusão da conta (30 dias para desistir). */
export function buildAccountDeletionQuarantineMail(
	input: MailInput & { requestedAt: Date; deadlineAt: Date }
): RenderedEmail {
	const { appBaseUrl, locale } = input
	const texts = EMAIL_TEXTS[locale].deletionRequested
	return renderEmail({
		appBaseUrl,
		locale,
		subject: texts.subject,
		title: texts.title,
		blocks: [
			{ type: 'text', value: texts.requestedAt(formatDateTime(input.requestedAt, locale)) },
			{ type: 'text', value: texts.quarantine },
			{ type: 'text', value: texts.deadline(formatDateTime(input.deadlineAt, locale)) },
			{ type: 'text', value: texts.howToCancel },
			{ type: 'action', label: texts.signIn, url: pageUrl(input, 'login') },
			{ type: 'text', value: texts.irreversible },
			{ type: 'note', value: texts.note },
			{ type: 'link', label: texts.details, url: pageUrl(input, 'account-delete') },
		],
	})
}

export function buildAccountDeletionCancelledMail(input: MailInput & { cancelledAt: Date }): RenderedEmail {
	const { appBaseUrl, locale } = input
	const texts = EMAIL_TEXTS[locale].deletionCancelled
	return renderEmail({
		appBaseUrl,
		locale,
		subject: texts.subject,
		title: texts.title,
		blocks: [
			{ type: 'text', value: texts.cancelledAt(formatDateTime(input.cancelledAt, locale)) },
			{ type: 'text', value: texts.restored },
			{ type: 'action', label: texts.signIn, url: pageUrl(input, 'login') },
			{ type: 'note', value: texts.note },
		],
	})
}

function pageUrl({ appBaseUrl, locale }: MailInput, path: string): string {
	return `${appBaseUrl.replace(/\/$/, '')}/${locale}/${path}`
}

function formatDateTime(date: Date, locale: AppLocale): string {
	const tag = { pt: 'pt-BR', en: 'en-US', es: 'es-ES' }[locale]
	return new Intl.DateTimeFormat(tag, { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' }).format(date)
}
