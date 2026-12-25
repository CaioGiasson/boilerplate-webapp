'use client'

import { useTranslations } from 'next-intl'
import { AccordionSection, StorageProgressBar } from '@/design-system'
import { Link } from '@/i18n/navigation'
import type { ProfileFormModel } from '@/components/auth/useProfileForm'

type ProfileStatisticsSectionProps = Pick<
	ProfileFormModel,
	| 'statisticsLoading'
	| 'statisticsLoaded'
	| 'statisticsFileCount'
	| 'statisticsUsedMegabytes'
	| 'statisticsUsedPercent'
> & { storeEnabled: boolean }

export function ProfileStatisticsSection({
	statisticsLoading,
	statisticsLoaded,
	statisticsFileCount,
	statisticsUsedMegabytes,
	statisticsUsedPercent,
	storeEnabled,
}: ProfileStatisticsSectionProps) {
	const t = useTranslations('profile')
	const tBilling = useTranslations('billing')

	return (
		<AccordionSection value="statistics" title={t('statistics')} data-testid="statistics-accordion">
			<div className="space-y-3">
				{statisticsLoading ? (
					<p className="text-sm text-muted-foreground">{t('statisticsLoading')}</p>
				) : !statisticsLoaded ? (
					<p className="text-sm text-destructive">{t('sectionLoadError')}</p>
				) : (
					<>
						<dl className="space-y-3 text-sm" data-testid="statistics-list">
							<div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
								<dt className="text-muted-foreground">{t('statisticsFileCount')}</dt>
								<dd className="font-medium tabular-nums" data-testid="statistics-file-count">
									{statisticsFileCount}
								</dd>
							</div>
							<div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
								<dt className="text-muted-foreground">{t('statisticsStorageUsed')}</dt>
								<dd className="font-medium tabular-nums" data-testid="statistics-storage-used">
									{t('statisticsStorageUsedValue', { megabytes: statisticsUsedMegabytes })}
								</dd>
							</div>
						</dl>
						<StorageProgressBar percentUsed={statisticsUsedPercent} data-testid="statistics-storage-bar" />
						{storeEnabled ? (
							<Link
								href="/store"
								className="touch-target relative inline-block text-sm underline underline-offset-4"
							>
								{tBilling('getMoreStorage')}
							</Link>
						) : null}
					</>
				)}
			</div>
		</AccordionSection>
	)
}
