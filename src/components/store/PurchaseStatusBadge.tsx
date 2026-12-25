import { useTranslations } from 'next-intl'
import type { PurchaseStatus } from '@/constants/products'
import { Badge, type BadgeVariant } from '@/design-system/Badge'
import type { PurchaseView } from '@/lib/billing-client'

const VARIANT: Record<PurchaseStatus, BadgeVariant> = {
	pending: 'neutral',
	awaiting_payment: 'warning',
	paid: 'success',
	failed: 'danger',
	expired: 'neutral',
}

export function PurchaseStatusBadge({ purchase }: { purchase: PurchaseView }) {
	const t = useTranslations('billing')
	if (purchase.disputed) return <Badge variant="danger">{t('disputed')}</Badge>
	if (purchase.refundedCents >= purchase.amountCents) return <Badge>{t('refunded')}</Badge>
	return <Badge variant={VARIANT[purchase.status]}>{t(`statuses.${purchase.status}`)}</Badge>
}
