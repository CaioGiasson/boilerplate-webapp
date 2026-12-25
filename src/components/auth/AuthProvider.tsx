'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { applyCloudSettingsToLocal, fetchCurrentUser, logoutRequest, type AuthUser } from '@/lib/auth-client'
import { useToast } from '@/design-system/Toast'
import { classifyThrownError } from '@/lib/api-error'
import { useTheme } from '@/components/theme-provider'
import { usePathname, useRouter } from '@/i18n/navigation'

type AuthContextValue = {
	user: AuthUser | null
	/** Ainda não se sabe se há sessão, inclusive quando a primeira consulta falha. Não trate como deslogado. */
	loading: boolean
	refresh: () => Promise<void>
	setUser: (user: AuthUser | null) => void
	logout: () => Promise<void>
}

const AuthContext = React.createContext<AuthContextValue | null>(null)

const MAX_RETRY_DELAY_MS = 30_000

/** A URL assinada da foto muda a cada consulta, e só `/auth/me` traz `impersonation`: nenhum dos dois conta como mudança. */
function isSameAccountState(a: AuthUser | null, b: AuthUser | null): boolean {
	const comparable = (user: AuthUser | null) => {
		if (!user) return ''
		const stable = {
			...user,
			photoUrl: Boolean(user.photoUrl),
			photoThumbnailUrl: null,
			impersonation: user.impersonation ?? null,
		}
		return JSON.stringify(Object.entries(stable).sort(([x], [y]) => x.localeCompare(y)))
	}
	return comparable(a) === comparable(b)
}

export function useAuth(): AuthContextValue {
	const context = React.useContext(AuthContext)
	if (!context) {
		throw new Error('useAuth must be used within AuthProvider')
	}
	return context
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
	const [user, setUserState] = React.useState<AuthUser | null>(null)
	const [loading, setLoading] = React.useState(true)
	const { setTheme } = useTheme()
	const router = useRouter()
	const pathname = usePathname()
	const locale = useLocale()

	const userRef = React.useRef<AuthUser | null>(null)
	/** Muda a cada consulta, login ou saída: a resposta de uma consulta anterior não vale mais. */
	const versionRef = React.useRef(0)
	/** Sem saber quem é a pessoa, a tela fica carregando: avisa uma vez o motivo. */
	const warnedRef = React.useRef(false)
	const [failures, setFailures] = React.useState(0)
	const { toast } = useToast()
	const tError = useTranslations('apiError')

	const setUser = React.useCallback(
		(next: AuthUser | null) => {
			versionRef.current += 1
			userRef.current = next
			setUserState(next)
			setLoading(false)
			setFailures(0)
			if (!next?.settings?.length) {
				return
			}

			const applied = applyCloudSettingsToLocal(next.settings)
			if (applied.theme) {
				setTheme(applied.theme)
			}
			if (applied.locale && applied.locale !== locale) {
				router.replace(pathname, { locale: applied.locale })
			}
		},
		[locale, pathname, router, setTheme]
	)

	const check = React.useCallback(
		async (options: { keepIfSame: boolean }) => {
			versionRef.current += 1
			const version = versionRef.current
			let current: AuthUser | null
			try {
				current = await fetchCurrentUser()
			} catch (error: unknown) {
				if (version !== versionRef.current) return
				// Quem estava na tela continua, e a consulta se repete até o servidor responder.
				setFailures((count) => count + 1)
				if (!userRef.current && !warnedRef.current) {
					warnedRef.current = true
					toast({ variant: 'error', title: tError(classifyThrownError(error)) })
				}
				return
			}
			if (version !== versionRef.current) return
			if (options.keepIfSame && userRef.current && isSameAccountState(userRef.current, current)) {
				// Trocar o objeto apagaria o que a pessoa está digitando no perfil.
				setFailures(0)
				return
			}
			setUser(current)
		},
		[setUser, tError, toast]
	)

	const refresh = React.useCallback(() => check({ keepIfSame: false }), [check])

	React.useEffect(() => {
		void refresh()
	}, [refresh])

	React.useEffect(() => {
		if (failures === 0) return
		const delay = Math.min(1000 * 2 ** (failures - 1), MAX_RETRY_DELAY_MS)
		const handle = window.setTimeout(() => void check({ keepIfSame: true }), delay)
		return () => window.clearTimeout(handle)
	}, [failures, check])

	React.useEffect(() => {
		const onVisible = () => {
			if (document.visibilityState === 'visible') void check({ keepIfSame: true })
		}
		document.addEventListener('visibilitychange', onVisible)
		return () => document.removeEventListener('visibilitychange', onVisible)
	}, [check])

	const logout = React.useCallback(async () => {
		try {
			await logoutRequest()
		} catch (error: unknown) {
			toast({ variant: 'error', title: tError(classifyThrownError(error)) })
			return
		}
		setUser(null)
		router.push('/')
	}, [router, setUser, tError, toast])

	const value = React.useMemo(
		() => ({
			user,
			loading,
			refresh,
			setUser,
			logout,
		}),
		[user, loading, refresh, setUser, logout]
	)

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
