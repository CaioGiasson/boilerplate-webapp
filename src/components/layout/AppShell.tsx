'use client'

import * as React from 'react'
import { ToastProvider } from '@/design-system'
import { MobileTabBar } from '@/components/layout/MobileTabBar'
import { Sidebar } from '@/components/layout/Sidebar'
import { PageTransition } from '@/components/layout/PageTransition'
import { AuthProvider, useAuth } from '@/components/auth/AuthProvider'
import { ImpersonationConsumer } from '@/components/auth/ImpersonationConsumer'
import { ImpersonationBanner } from '@/components/layout/ImpersonationBanner'
import { CookieNotice } from '@/components/legal/CookieNotice'
import { ForceAppUpdate } from '@/components/pwa/ForceAppUpdate'
import { PwaInstallBanner } from '@/components/pwa/PwaInstallBanner'
import { ServiceWorkerRegistrar } from '@/components/pwa/ServiceWorkerRegistrar'
import { useUnreadNotificationCount } from '@/hooks/useUnreadNotificationCount'

type AppShellProps = {
	children: React.ReactNode
}

export function AppShell({ children }: AppShellProps) {
	return (
		<ToastProvider>
			<AuthProvider>
				<ImpersonationConsumer />
				<ServiceWorkerRegistrar />
				<ForceAppUpdate />
				<ImpersonationBanner />
				<ShellLayout>{children}</ShellLayout>
			</AuthProvider>
		</ToastProvider>
	)
}

/** Menu lateral no computador e barra de abas no celular, em volta da página. */
function ShellLayout({ children }: AppShellProps) {
	const { user } = useAuth()
	const { count: unreadCount } = useUnreadNotificationCount(Boolean(user))

	return (
		<div
			className="flex h-[calc(100dvh-var(--app-banner-h,0px))] overflow-hidden bg-background pt-[max(0px,calc(env(safe-area-inset-top)-var(--app-banner-h,0px)))] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-foreground md:pb-[env(safe-area-inset-bottom)]"
			data-testid="app-shell"
		>
			<div className="hidden h-full shrink-0 md:flex">
				<Sidebar unreadCount={unreadCount} />
			</div>

			<div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
				<main className="app-scrollbar relative min-h-0 flex-1 overflow-y-auto">
					<PageTransition>{children}</PageTransition>
					<PwaInstallBanner />
					<CookieNotice />
				</main>
				<MobileTabBar unreadCount={unreadCount} />
			</div>
		</div>
	)
}
