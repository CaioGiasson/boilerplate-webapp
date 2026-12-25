import SettingsManager, { type SettingEntry } from '@/managers/Settings.manager'
import { normalizeUserRole, type UserRoleName } from '@/constants/userRole'

export type UserEntity = {
	id: string
	name: string | null
	nickname: string
	email: string
	passwordHash: string | null
	photoUrl: string | null
	photoThumbnailUrl: string | null
	googleLinkedAt: Date | null
	/** Conta Google vinculada (`sub`). `null` em vínculo anterior a este campo. */
	googleSub: string | null
	googleUnlinkedAt: Date | null
	settings: SettingEntry[]
	acceptedTermsAt: Date | null
	acceptedPrivacyAt: Date | null
	termsVersion: string | null
	privacyVersion: string | null
	dateOfBirth: Date | null
	ageVerifiedAt: Date | null
	emailVerifiedAt: Date | null
	pendingEmail: string | null
	emailTokenHash: string | null
	emailTokenPurpose: string | null
	emailTokenExpiresAt: Date | null
	lastLoginDevice: string | null
	createdAt: Date
	updatedAt: Date
	deletedAt: Date | null
	sessionsRevokedAt: Date | null
	role: UserRoleName
	/** Liberada para entrar com o login restrito (`npm run user-allow`). */
	loginAllowedAt: Date | null
	/** Banida pela moderação: não abre sessão. */
	bannedAt: Date | null
	/** 2FA ativo (app autenticador confirmado). O segredo nunca entra na entidade. */
	twoFactorEnabledAt: Date | null
}

export type PublicUser = Pick<
	UserEntity,
	| 'id'
	| 'name'
	| 'nickname'
	| 'email'
	| 'photoUrl'
	| 'photoThumbnailUrl'
	| 'settings'
	| 'emailVerifiedAt'
	| 'pendingEmail'
	| 'role'
> & {
	emailChallenge: 'none' | 'verify' | 'change_old' | 'change_new'
	hasPassword: boolean
	googleLinked: boolean
}

export function mapUser(user: {
	id: string
	name: string | null
	nickname: string
	email: string
	passwordHash: string | null
	photoUrl: string | null
	photoThumbnailUrl?: string | null
	googleLinkedAt?: Date | null
	googleSub?: string | null
	googleUnlinkedAt?: Date | null
	settings: unknown
	acceptedTermsAt: Date | null
	acceptedPrivacyAt: Date | null
	termsVersion: string | null
	privacyVersion: string | null
	dateOfBirth?: Date | null
	ageVerifiedAt?: Date | null
	emailVerifiedAt?: Date | null
	pendingEmail?: string | null
	emailTokenHash?: string | null
	emailTokenPurpose?: string | null
	emailTokenExpiresAt?: Date | null
	lastLoginDevice?: string | null
	createdAt: Date
	updatedAt: Date
	deletedAt: Date | null
	sessionsRevokedAt: Date | null
	role?: string | null
	loginAllowedAt?: Date | null
	bannedAt?: Date | null
	twoFactorEnabledAt?: Date | null
}): UserEntity {
	const settings = SettingsManager.list({
		settings: Array.isArray(user.settings) ? user.settings : [],
	})

	return {
		id: user.id,
		name: user.name,
		nickname: user.nickname,
		email: user.email,
		passwordHash: user.passwordHash ?? null,
		photoUrl: user.photoUrl,
		photoThumbnailUrl: user.photoThumbnailUrl ?? null,
		googleLinkedAt: user.googleLinkedAt ?? null,
		googleSub: user.googleSub ?? null,
		googleUnlinkedAt: user.googleUnlinkedAt ?? null,
		settings,
		acceptedTermsAt: user.acceptedTermsAt ?? null,
		acceptedPrivacyAt: user.acceptedPrivacyAt ?? null,
		termsVersion: user.termsVersion ?? null,
		privacyVersion: user.privacyVersion ?? null,
		dateOfBirth: user.dateOfBirth ?? null,
		ageVerifiedAt: user.ageVerifiedAt ?? null,
		emailVerifiedAt: user.emailVerifiedAt ?? null,
		pendingEmail: user.pendingEmail ?? null,
		emailTokenHash: user.emailTokenHash ?? null,
		emailTokenPurpose: user.emailTokenPurpose ?? null,
		emailTokenExpiresAt: user.emailTokenExpiresAt ?? null,
		lastLoginDevice: user.lastLoginDevice ?? null,
		createdAt: user.createdAt,
		updatedAt: user.updatedAt,
		deletedAt: user.deletedAt,
		sessionsRevokedAt: user.sessionsRevokedAt ?? null,
		role: normalizeUserRole(user.role),
		loginAllowedAt: user.loginAllowedAt ?? null,
		bannedAt: user.bannedAt ?? null,
		twoFactorEnabledAt: user.twoFactorEnabledAt ?? null,
	}
}

export function toPublicUser(user: UserEntity): PublicUser {
	const purpose = user.emailTokenPurpose
	const challenge = purpose === 'verify' || purpose === 'change_old' || purpose === 'change_new' ? purpose : 'none'

	return {
		id: user.id,
		name: user.name,
		nickname: user.nickname,
		email: user.email,
		photoUrl: user.photoUrl,
		photoThumbnailUrl: user.photoThumbnailUrl,
		settings: user.settings,
		emailVerifiedAt: user.emailVerifiedAt,
		pendingEmail: user.pendingEmail,
		role: user.role,
		emailChallenge: challenge,
		hasPassword: Boolean(user.passwordHash),
		googleLinked: Boolean(user.googleLinkedAt),
	}
}
