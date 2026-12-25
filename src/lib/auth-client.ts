import CookiesManager, { COOKIE_KEYS } from '@/managers/Cookies.manager'
import { SETTINGS_KEYS, type SettingEntry } from '@/managers/Settings.manager'
import type { AppLocale } from '@/constants/texts'
import { ApiClientError, fetchApi, kindFromHttpStatus, parseApiResponse } from '@/lib/api-error'

export { ApiClientError } from '@/lib/api-error'

export type AuthUser = {
	id: string
	name: string | null
	nickname: string
	email: string
	photoUrl: string | null
	photoThumbnailUrl: string | null
	settings: SettingEntry[]
	emailVerifiedAt: string | null
	pendingEmail: string | null
	emailChallenge: 'none' | 'verify' | 'change_old' | 'change_new'
	hasPassword: boolean
	googleLinked: boolean
	role: 'USER' | 'ADMIN'
	/** Preenchido enquanto a sessão é de impersonamento (admin atuando como este usuário). */
	impersonation?: { expiresAt: string } | null
}

async function parseApi<T>(response: Response): Promise<T> {
	return parseApiResponse<T>(response)
}

/** `null` só quando o servidor diz que não há sessão. Falha de rede ou do servidor lança: não prova nada sobre ela. */
export async function fetchCurrentUser(): Promise<AuthUser | null> {
	const response = await fetchApi('/api/v1/auth/me', { credentials: 'include' })
	if (response.status === 401 || response.status === 403) {
		return null
	}
	const data = await parseApi<{ user: AuthUser; impersonation?: { expiresAt: string } | null }>(response)
	return { ...data.user, impersonation: data.impersonation ?? null }
}

/** Login concluído: conta em quarentena de exclusão (decidir) ou sessão aberta. */
export type LoginCompleted =
	| { deletionDecisionRequired: true; twoFactorRequired?: false; deletedAt: string; deadlineAt: string }
	| { deletionDecisionRequired?: false; twoFactorRequired?: false; user: AuthUser; settings: SettingEntry[] }

/** Senha certa em conta com 2FA: ainda sem sessão; o código vai em `verifyTwoFactorLoginRequest`. */
export type LoginTwoFactorRequired = { twoFactorRequired: true; challengeToken: string }

export async function loginRequest(input: {
	identifier: string
	password: string
	captchaToken?: string
}): Promise<LoginCompleted | LoginTwoFactorRequired> {
	const response = await fetchApi('/api/v1/auth/login', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

export async function verifyTwoFactorLoginRequest(input: {
	challengeToken: string
	code?: string
	recoveryCode?: string
}): Promise<LoginCompleted> {
	const response = await fetchApi('/api/v1/auth/2fa/verify', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

export type TwoFactorStatus = { available: boolean; enabled: boolean; recoveryCodesRemaining: number }

export async function getTwoFactorStatusRequest(): Promise<TwoFactorStatus> {
	const response = await fetchApi('/api/v1/users/me/2fa', { credentials: 'include' })
	return parseApi(response)
}

async function postTwoFactor<T>(path: string, body?: unknown): Promise<T> {
	const response = await fetchApi(`/api/v1/users/me/2fa/${path}`, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body ?? {}),
	})
	return parseApi<T>(response)
}

export function beginTwoFactorSetupRequest(): Promise<{ secret: string; otpauthUri: string }> {
	return postTwoFactor('setup')
}

export function enableTwoFactorRequest(code: string): Promise<{ recoveryCodes: string[] }> {
	return postTwoFactor('enable', { code })
}

export function disableTwoFactorRequest(input: {
	password: string
	code?: string
	recoveryCode?: string
}): Promise<{ ok: true }> {
	return postTwoFactor('disable', input)
}

export async function unlinkGoogleRequest(password: string): Promise<{ ok: true }> {
	const response = await fetchApi('/api/v1/users/me/google/unlink', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ password }),
	})
	return parseApi(response)
}

export function regenerateRecoveryCodesRequest(code: string): Promise<{ recoveryCodes: string[] }> {
	return postTwoFactor('recovery-codes', { code })
}

export async function registerRequest(input: {
	nickname: string
	email: string
	password: string
	passwordConfirmation: string
	birthDate: string
	acceptedTerms: boolean
	acceptedPrivacy: boolean
	settings?: SettingEntry[]
	locale?: AppLocale
	captchaToken?: string
}): Promise<{ user: AuthUser }> {
	const response = await fetchApi('/api/v1/auth/register', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

export async function sendEmailVerificationRequest(locale?: AppLocale): Promise<{
	user: AuthUser
	sent: boolean
}> {
	const response = await fetchApi('/api/v1/auth/email/verify/send', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(locale ? { locale } : {}),
	})
	return parseApi(response)
}

export async function confirmEmailChallengeRequest(input: {
	token: string
	locale?: AppLocale
}): Promise<{ user: AuthUser }> {
	const response = await fetchApi('/api/v1/auth/email/confirm', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

export async function forgotPasswordRequest(input: {
	email: string
	locale?: AppLocale
	captchaToken?: string
}): Promise<void> {
	const response = await fetchApi('/api/v1/auth/password/forgot', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	await parseApi(response)
}

export async function resetPasswordRequest(input: {
	token: string
	newPassword: string
	newPasswordConfirmation: string
}): Promise<void> {
	const response = await fetchApi('/api/v1/auth/password/reset', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	await parseApi(response)
}

export async function requestEmailChangeRequest(input: {
	password: string
	newEmail: string
	locale?: AppLocale
}): Promise<{ user: AuthUser; willUnlinkGoogle: boolean }> {
	const response = await fetchApi('/api/v1/users/me/email/change', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

export async function logoutRequest(): Promise<void> {
	const response = await fetchApi('/api/v1/auth/logout', {
		method: 'POST',
		credentials: 'include',
	})
	if (!response.ok) {
		throw new ApiClientError('Logout failed', 'UNKNOWN', kindFromHttpStatus(response.status), response.status)
	}
}

export async function checkNicknameExists(nickname: string): Promise<boolean> {
	const response = await fetchApi(`/api/v1/nickname/${encodeURIComponent(nickname)}`, {
		credentials: 'include',
	})
	if (response.status === 404) {
		return false
	}
	await parseApi(response)
	return true
}

export async function updateProfileRequest(
	userId: string,
	body: { name?: string | null; nickname?: string; photoUrl?: null }
): Promise<AuthUser> {
	const response = await fetchApi(`/api/v1/users/${userId}`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	})
	const data = await parseApi<{ user: AuthUser }>(response)
	return data.user
}

export async function changePasswordRequest(
	userId: string,
	body: {
		currentPassword: string
		newPassword: string
		newPasswordConfirmation: string
	}
): Promise<void> {
	const response = await fetchApi(`/api/v1/users/${userId}/password`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	})
	await parseApi(response)
}

export async function uploadPhotoRequest(userId: string, dataUrl: string): Promise<AuthUser> {
	const response = await fetchApi(`/api/v1/users/${userId}/photo`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ image: dataUrl }),
	})
	const data = await parseApi<{ user: AuthUser }>(response)
	return data.user
}

export async function setUserSettingRequest(
	userId: string,
	key: string,
	value: string | number | boolean | null
): Promise<AuthUser> {
	const response = await fetchApi(`/api/v1/users/${userId}/settings`, {
		method: 'PATCH',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ key, value }),
	})
	const data = await parseApi<{ user: AuthUser }>(response)
	return data.user
}

export async function exportUserDataRequest(): Promise<{
	exportedAt: string
	user: AuthUser
	files: Array<{
		id: string
		key: string
		url: string
		category: string
		mimeType: string
		sizeBytes: number
		createdAt: string
	}>
}> {
	const response = await fetchApi('/api/v1/users/me/export', {
		credentials: 'include',
	})
	return parseApi(response)
}

export async function deleteAccountRequest(input: {
	currentPassword?: string
	locale?: AppLocale
}): Promise<{ ok: true; deletedAt: string; deadlineAt: string }> {
	const response = await fetchApi('/api/v1/users/me', {
		method: 'DELETE',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

export async function getAccountDeletionStatusRequest(): Promise<{ deletedAt: string; deadlineAt: string }> {
	const response = await fetchApi('/api/v1/users/me/deletion', {
		credentials: 'include',
	})
	return parseApi(response)
}

export async function cancelAccountDeletionRequest(locale?: AppLocale): Promise<{
	user: AuthUser
	settings: SettingEntry[]
}> {
	const response = await fetchApi('/api/v1/users/me/deletion/cancel', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(locale ? { locale } : {}),
	})
	return parseApi(response)
}

export async function keepAccountDeletionRequest(): Promise<void> {
	const response = await fetchApi('/api/v1/users/me/deletion/keep', {
		method: 'POST',
		credentials: 'include',
	})
	await parseApi(response)
}

export type ActiveSessionDto = {
	id: string
	device: string
	deviceName: string | null
	createdAt: string
	exp: string
	current: boolean
}

export type UserStorageStatsDto = {
	fileCount: number
	usedBytes: number
	quotaBytes: number
}

export async function getUserStorageStatsRequest(): Promise<UserStorageStatsDto> {
	const response = await fetchApi('/api/v1/users/me/stats', {
		credentials: 'include',
	})
	return parseApi(response)
}

export async function listSessionsRequest(): Promise<{ sessions: ActiveSessionDto[] }> {
	const response = await fetchApi('/api/v1/users/me/sessions', {
		credentials: 'include',
	})
	return parseApi(response)
}

export async function revokeSessionRequest(sessionId: string): Promise<void> {
	const response = await fetchApi(`/api/v1/users/me/sessions/${encodeURIComponent(sessionId)}`, {
		method: 'DELETE',
		credentials: 'include',
	})
	await parseApi(response)
}

export async function revokeOtherSessionsRequest(): Promise<{ ok: true; revokedCount: number }> {
	const response = await fetchApi('/api/v1/users/me/sessions', {
		method: 'DELETE',
		credentials: 'include',
	})
	return parseApi(response)
}

export async function fetchGoogleOAuthReady(): Promise<boolean> {
	const response = await fetchApi('/api/v1/auth/google/ready', { credentials: 'include' })
	if (!response.ok) {
		return false
	}
	const data = await parseApi<{ ready: boolean }>(response)
	return data.ready === true
}

/** Navigates to Google OAuth start (full page redirect). */
export function startGoogleOAuth(returnUrl?: string): void {
	const params = new URLSearchParams()
	if (returnUrl) {
		params.set('returnUrl', returnUrl)
	}
	const query = params.toString()
	window.location.assign(`/api/v1/auth/google/start${query ? `?${query}` : ''}`)
}

export async function completeGoogleRegistrationRequest(input: {
	birthDate: string
	acceptedTerms: true
	acceptedPrivacy: true
	locale: AppLocale
}): Promise<{ user: AuthUser; returnUrl: string }> {
	const response = await fetchApi('/api/v1/auth/google/complete-registration', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

/** Conta com 2FA: sem `code` nem `recoveryCode`, a API responde `TWO_FACTOR_REQUIRED`. */
export async function linkGoogleAccountRequest(input: {
	password: string
	code?: string
	recoveryCode?: string
}): Promise<{ user: AuthUser; returnUrl: string }> {
	const response = await fetchApi('/api/v1/auth/google/link', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(input),
	})
	return parseApi(response)
}

/**
 * Aplica settings da nuvem sobre cookies locais (nuvem vence).
 */
export function applyCloudSettingsToLocal(settings: SettingEntry[]): {
	theme?: 'light' | 'dark'
	locale?: AppLocale
} {
	const result: { theme?: 'light' | 'dark'; locale?: AppLocale } = {}

	for (const entry of settings) {
		if (entry.key === SETTINGS_KEYS.DARK_MODE) {
			const dark = entry.value === true || entry.value === 'true'
			const theme = dark ? 'dark' : 'light'
			CookiesManager.set(COOKIE_KEYS.THEME, theme)
			result.theme = theme
		}
		if (entry.key === SETTINGS_KEYS.LANGUAGE && typeof entry.value === 'string') {
			CookiesManager.set(COOKIE_KEYS.LOCALE, entry.value)
			result.locale = entry.value as AppLocale
		}
	}

	return result
}

export type AdminUserRow = {
	id: string
	nickname: string
	emailMasked: string
	role: 'USER' | 'ADMIN'
	emailVerified: boolean
	banned: boolean
	createdAt: string
}

export type AdminUsersPage = {
	items: AdminUserRow[]
	pageInfo: { nextCursor: string | null; hasNext: boolean; limit: number }
}

export async function listAdminUsersRequest(
	params: { cursor?: string; q?: string; order?: 'asc' | 'desc' } = {}
): Promise<AdminUsersPage> {
	const search = new URLSearchParams()
	if (params.cursor) search.set('cursor', params.cursor)
	if (params.q) search.set('q', params.q)
	if (params.order) search.set('order', params.order)
	const query = search.toString()
	const response = await fetchApi(`/api/v1/admin/users${query ? `?${query}` : ''}`, { credentials: 'include' })
	return parseApi<AdminUsersPage>(response)
}

export type AdminAuditParty = { id: string; nickname: string | null }

export type AdminAuditEventRow = {
	id: string
	action: string
	actorType: string
	actor: AdminAuditParty | null
	target: AdminAuditParty | null
	createdAt: string
}

export type AdminAuditEventsPage = {
	items: AdminAuditEventRow[]
	pageInfo: { nextCursor: string | null; hasNext: boolean; limit: number }
}

export async function listAdminAuditEventsRequest(
	params: { cursor?: string; action?: string; order?: 'asc' | 'desc' } = {}
): Promise<AdminAuditEventsPage> {
	const search = new URLSearchParams()
	if (params.cursor) search.set('cursor', params.cursor)
	if (params.action) search.set('action', params.action)
	if (params.order) search.set('order', params.order)
	const query = search.toString()
	const response = await fetchApi(`/api/v1/admin/audit-events${query ? `?${query}` : ''}`, {
		credentials: 'include',
	})
	return parseApi<AdminAuditEventsPage>(response)
}

export async function createImpersonationTokenRequest(userId: string): Promise<{ token: string; expiresAt: string }> {
	const response = await fetchApi(`/api/v1/admin/users/${encodeURIComponent(userId)}/impersonation-token`, {
		method: 'POST',
		credentials: 'include',
	})
	return parseApi(response)
}

export async function startImpersonationRequest(token: string): Promise<{ expiresAt: string }> {
	const response = await fetchApi('/api/v1/auth/impersonate', {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ token }),
	})
	return parseApi(response)
}
