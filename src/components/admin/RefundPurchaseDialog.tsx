'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useProductName } from '@/components/store/useProductName'
import { Button } from '@/design-system/Button'
import { Modal } from '@/design-system/Modal'
import { TextInput } from '@/design-system/TextInput'
import { useToast } from '@/design-system/Toast'
import { ApiClientError } from '@/lib/api-error'
import { refundPurchaseRequest, type AdminPurchaseRow } from '@/lib/billing-client'
import { formatMoney, minorUnitDigits } from '@/utils/money'

const ERROR_TEXT = {
	PURCHASE_CHANGED: 'refundChanged',
	PURCHASE_NOT_PAID: 'refundChanged',
	REFUND_REJECTED: 'refundRejected',
} as const

/** Devolve tudo ou parte de uma compra. */
export function RefundPurchaseDialog({
	purchase,
	onClose,
	onChanged,
}: {
	purchase: AdminPurchaseRow
	onClose: () => void
	/** A compra mudou, por este reembolso ou por outro motivo: recarregue a lista. */
	onChanged: () => void
}) {
	const t = useTranslations('billing')
	const locale = useLocale()
	const productName = useProductName()
	const { toast } = useToast()
	const formId = React.useId()
	const { amountCents, refundedCents, currency } = purchase
	const digits = minorUnitDigits(currency)
	const maxCents = amountCents - refundedCents
	const [amount, setAmount] = React.useState((maxCents / 10 ** digits).toFixed(digits))
	const [saving, setSaving] = React.useState(false)
	// Um id até a Stripe responder: enviar de novo depois de uma falha de rede não reembolsa duas vezes.
	const [requestId, setRequestId] = React.useState(() => crypto.randomUUID())

	const cents = Math.round(Number(amount) * 10 ** digits)
	const valid = Number.isInteger(cents) && cents >= 1 && cents <= maxCents
	const money = (value: number) => formatMoney(value, currency, locale)

	const onSubmit = async (event: React.FormEvent) => {
		event.preventDefault()
		if (!valid) return
		setSaving(true)
		try {
			await refundPurchaseRequest(purchase.id, {
				amountCents: cents,
				seenRefundedCents: refundedCents,
				requestId,
			})
			toast({ variant: 'success', title: t('refundDone') })
			onChanged()
		} catch (error: unknown) {
			const code = error instanceof ApiClientError ? error.code : undefined
			const text = ERROR_TEXT[code as keyof typeof ERROR_TEXT] ?? 'refundError'
			toast({ variant: 'error', title: t(text) })
			// Com o mesmo id, a Stripe repetiria a recusa.
			if (text === 'refundRejected') setRequestId(crypto.randomUUID())
			if (text === 'refundChanged') onChanged()
			else setSaving(false)
		}
	}

	return (
		<Modal
			open
			onOpenChange={onClose}
			title={t('refundTitle', { product: productName(purchase.productKey) })}
			description={t('refundDescription', {
				nickname: purchase.buyerNickname ?? t('deletedAccount'),
				amount: money(amountCents),
				refunded: money(refundedCents),
			})}
			closeLabel={t('close')}
			data-testid="refund-dialog"
			footer={
				<>
					<Button type="button" variant="outline" onClick={onClose}>
						{t('cancel')}
					</Button>
					<Button type="submit" form={formId} variant="destructive" disabled={saving || !valid}>
						{t('refund')}
					</Button>
				</>
			}
		>
			<form id={formId} onSubmit={onSubmit}>
				<TextInput
					label={t('refundAmount', { currency: currency.toUpperCase() })}
					type="number"
					inputMode="decimal"
					required
					min={1 / 10 ** digits}
					max={maxCents / 10 ** digits}
					step={1 / 10 ** digits}
					value={amount}
					error={valid ? undefined : t('refundInvalid', { min: money(1), max: money(maxCents) })}
					onChange={(event) => setAmount(event.target.value)}
				/>
			</form>
		</Modal>
	)
}
