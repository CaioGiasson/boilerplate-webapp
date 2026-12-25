import { getAppBaseUrl } from '@/config/env'
import { EMAIL_TEXTS, type PurchaseDetails } from '@/constants/emailTexts'
import type { AppLocale } from '@/constants/texts'
import LogManager from '@/managers/Log.manager'
import type { Injectables } from '@/masterPorts/UseCase.masterport'
import SettingsManager from '@/managers/Settings.manager'
import { isAnonymized } from '@/repositories/User.helpers'
import type { UserEntity } from '@/repositories/User.repository'
import type { EmailPort } from '@/services/Email/email.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { buildPurchaseMail, type PurchaseNotice } from '@/utils/emailMessages'

export type BillingNotice = {
	user: UserEntity
	notice: PurchaseNotice
	path: string
	details: (locale: AppLocale) => PurchaseDetails
}

export type BillingNotifiers = { createNotification: CreateNotification; emailService: EmailPort }

/** Agenda os avisos, no sino e por e-mail, para depois do commit. Falha no aviso não desfaz a cobrança. */
export function sendBillingNotices(
	injectables: Injectables,
	{ createNotification, emailService }: BillingNotifiers,
	notices: BillingNotice[]
): void {
	const messages = notices.filter(({ user }) => !isAnonymized(user))
	if (messages.length === 0) return

	injectables.afterCommit(async () => {
		const results = await Promise.allSettled(
			messages.flatMap(({ user, notice, path, details }) => {
				const locale = SettingsManager.locale(user)
				const texts = EMAIL_TEXTS[locale][notice]
				return [
					createNotification.run({
						userId: user.id,
						type: 'PURCHASE',
						title: texts.title,
						text: texts.body(details(locale)),
						link: path,
					}),
					user.emailVerifiedAt &&
						emailService.send({
							to: user.email,
							...buildPurchaseMail({
								appBaseUrl: getAppBaseUrl(),
								locale,
								notice,
								path,
								details: details(locale),
							}),
						}),
				]
			})
		)
		for (const result of results) {
			if (result.status === 'rejected') LogManager.error('Failed to send billing notice', result.reason)
		}
	})
}
