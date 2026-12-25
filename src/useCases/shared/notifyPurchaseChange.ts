import { isProductKey } from '@/constants/products'
import { messagesByLocale, type AppLocale } from '@/constants/texts'
import type { Injectables } from '@/masterPorts/UseCase.masterport'
import type { PurchaseRecord } from '@/repositories/Purchase.repository'
import UserRepository from '@/repositories/User.repository'
import { isDisputeClosed, withholdsDelivery } from '@/services/Billing/disputes'
import { sendBillingNotices, type BillingNotice, type BillingNotifiers } from '@/useCases/shared/billingNotices'
import type { PurchaseNotice } from '@/utils/emailMessages'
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

/** Avisa quem comprou e os admins do que mudou na compra. */
export async function notifyPurchaseChange(
	injectables: Injectables,
	input: BillingNotifiers & { before: PurchaseRecord; after: PurchaseRecord }
): Promise<void> {
	const { before, after } = input
	const users = new UserRepository(injectables.prisma)
	const { currency } = after
	const detailsOf = (amountCents: number) => (locale: AppLocale) => ({
		product: productName(after.productKey, locale),
		amount: formatMoney(amountCents, currency, locale),
	})
	const notices: BillingNotice[] = []

	const toBuyer = buyerNotice(before, after)
	const buyer = toBuyer && (await users.findByIdIncludingDeleted(after.userId))
	if (toBuyer && buyer) {
		const amountCents = toBuyer === 'purchaseRefunded' ? after.refundedCents : after.amountCents
		notices.push({ user: buyer, notice: toBuyer, path: '/store', details: detailsOf(amountCents) })
	}

	const toAdmins: Array<{ notice: PurchaseNotice; amountCents: number }> = []
	const aboutDispute = disputeNotice(before, after)
	if (aboutDispute) toAdmins.push({ notice: aboutDispute, amountCents: after.amountCents })
	const returnedCents = before.refundedCents - after.refundedCents
	if (returnedCents > 0) toAdmins.push({ notice: 'refundFailed', amountCents: returnedCents })
	if (toAdmins.length > 0) {
		const path = '/admin?tab=purchases'
		for (const user of await users.listAdmins()) {
			notices.push(
				...toAdmins.map(({ notice, amountCents }) => ({ user, notice, path, details: detailsOf(amountCents) }))
			)
		}
	}
	sendBillingNotices(injectables, input, notices)
}
