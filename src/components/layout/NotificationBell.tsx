import { Bell } from 'lucide-react'
import { Icon } from '@/design-system'

/** Sino com o número de não lidas. */
export function NotificationBell({ unreadCount, testId }: { unreadCount: number; testId: string }) {
	return (
		<span className="relative inline-flex">
			<Icon icon={Bell} />
			{unreadCount > 0 ? (
				<span
					className="absolute -top-2.5 -right-2.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] leading-4 font-medium text-white"
					data-testid={testId}
				>
					{unreadCount > 99 ? '99+' : unreadCount}
				</span>
			) : null}
		</span>
	)
}
