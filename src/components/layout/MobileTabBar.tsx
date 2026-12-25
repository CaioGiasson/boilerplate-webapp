'use client'

import * as React from 'react'
import { LogIn, Menu, User } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Link, usePathname } from '@/i18n/navigation'
import { Icon, TabBar, TabBarItem } from '@/design-system'
import { NotificationBell } from '@/components/layout/NotificationBell'
import { Sidebar } from '@/components/layout/Sidebar'
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet'
import { useAuth } from '@/components/auth/AuthProvider'
import { NAV_ITEMS } from '@/constants/navigation'

/** Navegação do celular: os destinos principais, os da conta e o menu lateral, que tem todos. */
export function MobileTabBar({ unreadCount }: { unreadCount: number }) {
	const t = useTranslations('nav')
	const pathname = usePathname()
	const { user, loading } = useAuth()
	const [menuOpen, setMenuOpen] = React.useState(false)

	const tab = (href: React.ComponentProps<typeof Link>['href'] & string, label: string, icon: React.ReactNode) => (
		<TabBarItem key={href} asChild active={pathname === href}>
			<Link href={href} data-testid={`tab-${href.slice(1) || 'home'}`}>
				{icon}
				<span className="max-w-full truncate">{label}</span>
			</Link>
		</TabBarItem>
	)

	return (
		<TabBar label={t('mainNavigation')} className="md:hidden" data-testid="mobile-tab-bar">
			{NAV_ITEMS.filter((item) => item.placement === 'main').map((item) =>
				tab(item.href, t(item.labelKey), <Icon icon={item.icon} />)
			)}
			{user ? (
				<>
					{tab(
						'/notifications',
						t('notifications'),
						<NotificationBell unreadCount={unreadCount} testId="tab-notifications-badge" />
					)}
					{tab('/profile', t('profile'), <Icon icon={User} />)}
				</>
			) : loading ? null : (
				tab('/login', t('signIn'), <Icon icon={LogIn} />)
			)}
			<Sheet open={menuOpen} onOpenChange={setMenuOpen}>
				<SheetTrigger asChild>
					<TabBarItem data-testid="mobile-menu-trigger">
						<Icon icon={Menu} />
						<span className="max-w-full truncate">{t('menu')}</span>
					</TabBarItem>
				</SheetTrigger>
				<SheetContent title={t('menu')} closeLabel={t('closeMenu')}>
					<Sidebar unreadCount={unreadCount} onNavigate={() => setMenuOpen(false)} />
				</SheetContent>
			</Sheet>
		</TabBar>
	)
}
