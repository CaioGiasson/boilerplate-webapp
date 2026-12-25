import { getAppBaseUrl } from '@/config/env'
import { EMAIL_TEXTS } from '@/constants/emailTexts'
import { isProductKey } from '@/constants/products'
import { messagesByLocale, type AppLocale } from '@/constants/texts'
import type { Injectables } from '@/masterPorts/UseCase.masterport'
import LogManager from '@/managers/Log.manager'
import SettingsManager from '@/managers/Settings.manager'
import type { PurchaseRecord } from '@/repositories/Purchase.repository'
import UserRepository, { type UserEntity } from '@/repositories/User.repository'
import { isAnonymized } from '@/repositories/User.helpers'
import { isDisputeClosed, withholdsDelivery } from '@/services/Billing/disputes'
import type { EmailPort } from '@/services/Email/email.port'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { buildPurchaseMail, type PurchaseNotice } from '@/utils/emailMessages'
import { formatMoney } from '@/utils/money'

export function productName(productKey: string, locale: AppLocale): string {
	return isProductKey(productKey) ? messagesByLocale[locale].billing.products[productKey].name : productKey
}

function buyerNotice(before: PurchaseRecord, after: PurchaseRecord): PurchaseNotice | null {
	if (after.refundedCents > before.refundedCents) return 'purchaseRefunded'
	if (after.status === before.status) return null
	if (after.status === 'paid') return 'purchasePaid'
	return after.status === 'failed' ? 'purchaseFailed' : null
}

/** Consulta do banco que vira contestação avisa de novo: agora o dinheiro saiu e há prazo para responder. */
function disputeNotice({ disputeStatus: before }: PurchaseRecord, { disputeStatus: after }: PurchaseRecord) {
	if (after === null || after === before) return null
	if (isDisputeClosed(after)) return 'disputeClosed'
	const opened = before === null || isDisputeClosed(before)
	return opened || (withholdsDelivery(after) && !withholdsDelivery(before)) ? 'disputeOpened' : null
}

/** Agenda os avisos, no sino e por e-mail, para depois do commit. Falha no aviso não desfaz a compra. */
export async function notifyPurchaseChange(
	injectables: Injectables,
	input: {
		before: PurchaseRecord
		after: PurchaseRecord
		createNotification: CreateNotification
		emailService: EmailPort
	}
): Promise<void> {
	const { before, after, createNotification, emailService } = input
	const users = new UserRepository(injectables.prisma)
	const messages: Array<{ user: UserEntity; notice: PurchaseNotice; path: string; amountCents: number }> = []

	const toBuyer = buyerNotice(before, after)
	const buyer = toBuyer && (await users.findByIdIncludingDeleted(after.userId))
	if (toBuyer && buyer && !isAnonymized(buyer)) {
		const amountCents = toBuyer === 'purchaseRefunded' ? after.refundedCents : after.amountCents
		messages.push({ user: buyer, notice: toBuyer, path: '/store', amountCents })
	}
	const toAdmins: Array<{ notice: PurchaseNotice; amountCents: number }> = []
	const aboutDispute = disputeNotice(before, after)
	if (aboutDispute) toAdmins.push({ notice: aboutDispute, amountCents: after.amountCents })
	const returnedCents = before.refundedCents - after.refundedCents
	if (returnedCents > 0) toAdmins.push({ notice: 'refundFailed', amountCents: returnedCents })
	if (toAdmins.length > 0) {
		for (const user of await users.listAdmins()) {
			messages.push(...toAdmins.map((message) => ({ ...message, user, path: '/admin?tab=purchases' })))
		}
	}
	if (messages.length === 0) return

	injectables.afterCommit(async () => {
		const results = await Promise.allSettled(
			messages.flatMap(({ user, notice, path, amountCents }) => {
				const locale = SettingsManager.locale(user)
				const texts = EMAIL_TEXTS[locale][notice]
				const details = {
					product: productName(after.productKey, locale),
					amount: formatMoney(amountCents, after.currency, locale),
				}
				return [
					createNotification.run({
						userId: user.id,
						type: 'PURCHASE',
						title: texts.title,
						text: texts.body(details),
						link: path,
					}),
					user.emailVerifiedAt &&
						emailService.send({
							to: user.email,
							...buildPurchaseMail({ appBaseUrl: getAppBaseUrl(), locale, notice, path, details }),
						}),
				]
			})
		)
		for (const result of results) {
			if (result.status === 'rejected') LogManager.error('Failed to notify purchase change', result.reason)
		}
	})
}
