import { Prisma } from '@prisma/client'
import { NotFoundError, RepositoryError } from '@/errors'
import type { SettingEntry } from '@/managers/Settings.manager'
import { escapeRegex } from '@/utils/escapeRegex'
import { canonicalizeNickname } from '@/utils/nickname'
import { mapUser, type UserEntity } from '@/repositories/User.dto'
import { storageQuotaBytes } from '@/constants/storageQuota'
import { activeWhere, anonymizedNickname, isAnonymized, isUniqueConstraintError } from '@/repositories/User.helpers'
import { keysetOrderBy, keysetWhere, type KeysetCursor, type PageOrder } from '@/utils/pagination'

export type { UserEntity, PublicUser } from '@/repositories/User.dto'
export { toPublicUser } from '@/repositories/User.dto'
export { isUniqueConstraintError } from '@/repositories/User.helpers'

export default class UserRepository {
	private prisma: Prisma.TransactionClient

	constructor(prisma: Prisma.TransactionClient) {
		this.prisma = prisma
	}

	async create(input: {
		nickname: string
		email: string
		passwordHash?: string | null
		name?: string | null
		photoUrl?: string | null
		googleLinkedAt?: Date | null
		googleSub?: string | null
		emailVerifiedAt?: Date | null
		settings?: SettingEntry[]
		acceptedTermsAt?: Date | null
		acceptedPrivacyAt?: Date | null
		termsVersion?: string | null
		privacyVersion?: string | null
		dateOfBirth?: Date | null
		ageVerifiedAt?: Date | null
	}): Promise<UserEntity> {
		try {
			const settings = (input.settings ?? []).map((entry) => ({
				key: entry.key,
				value: entry.value as Prisma.InputJsonValue,
			}))

			const user = await this.prisma.user.create({
				data: {
					nickname: input.nickname,
					email: input.email.toLowerCase(),
					passwordHash: input.passwordHash ?? null,
					name: input.name ?? null,
					photoUrl: input.photoUrl ?? null,
					googleLinkedAt: input.googleLinkedAt ?? null,
					googleSub: input.googleSub ?? null,
					emailVerifiedAt: input.emailVerifiedAt ?? null,
					deletedAt: null,
					settings,
					acceptedTermsAt: input.acceptedTermsAt ?? null,
					acceptedPrivacyAt: input.acceptedPrivacyAt ?? null,
					termsVersion: input.termsVersion ?? null,
					privacyVersion: input.privacyVersion ?? null,
					dateOfBirth: input.dateOfBirth ?? null,
					ageVerifiedAt: input.ageVerifiedAt ?? null,
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (isUniqueConstraintError(error)) {
				throw error
			}
			throw new RepositoryError('Failed to create user', error)
		}
	}

	async findByEmail(email: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: activeWhere({ email: email.toLowerCase() }),
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by email', error)
		}
	}

	async findByPendingEmail(email: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: activeWhere({ pendingEmail: email.toLowerCase() }),
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by pending email', error)
		}
	}

	async findByNickname(nickname: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: activeWhere({ nickname: canonicalizeNickname(nickname) }),
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by nickname', error)
		}
	}

	async findById(id: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: activeWhere({ id }),
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by id', error)
		}
	}

	/**
	 * Contas ativas por cursor (painel admin). `limit` já deve vir com a linha extra (`toPage`).
	 * `q` filtra por trecho do nickname; o e-mail fica de fora de propósito (o admin só o vê mascarado).
	 */
	async listActiveKeyset(input: {
		cursor?: KeysetCursor
		limit: number
		order: PageOrder
		q?: string
	}): Promise<UserEntity[]> {
		try {
			const rows = await this.prisma.user.findMany({
				where: activeWhere({
					...(input.q ? { nickname: { contains: escapeRegex(input.q), mode: 'insensitive' } } : {}),
					...keysetWhere(input.cursor, input.order),
				}),
				orderBy: keysetOrderBy(input.order),
				take: input.limit,
			})
			return rows.map((row) => mapUser(row))
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list users', error)
		}
	}

	/** Apelidos por id para telas de admin (inclui contas em quarentena/anonimizadas). Ids sem conta ficam de fora. */
	/** Conta apagada de vez fica de fora: não há mais quem mostrar. */
	async findNicknamesByIds(ids: string[]): Promise<Map<string, string>> {
		if (ids.length === 0) return new Map()
		try {
			const rows = await this.prisma.user.findMany({
				where: { id: { in: ids } },
				select: { id: true, nickname: true },
			})
			return new Map(rows.filter((row) => !isAnonymized(row)).map((row) => [row.id, row.nickname]))
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find nicknames', error)
		}
	}

	/** Includes soft-deleted / quarantined users (login restore + decision auth). */
	async findByIdIncludingDeleted(id: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({ where: { id } })
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by id', error)
		}
	}

	async findByEmailIncludingDeleted(email: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: { email: email.toLowerCase() },
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by email', error)
		}
	}

	async findByNicknameIncludingDeleted(nickname: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: { nickname: canonicalizeNickname(nickname) },
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by nickname', error)
		}
	}

	/**
	 * Garante que o id pertence a um usuário ativo antes de mutações.
	 * `update` do Prisma (Mongo) só aceita where único e ignora soft-delete.
	 */
	private async requireActiveUser(id: string): Promise<UserEntity> {
		const user = await this.findById(id)
		if (!user) {
			throw new NotFoundError('User not found')
		}
		return user
	}

	async updateProfile(
		id: string,
		data: {
			name?: string | null
			nickname?: string
			settings?: SettingEntry[]
			photoUrl?: string | null
			photoThumbnailUrl?: string | null
		}
	): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)

			const user = await this.prisma.user.update({
				where: { id },
				data: {
					...(data.name !== undefined ? { name: data.name } : {}),
					...(data.nickname !== undefined ? { nickname: data.nickname } : {}),
					...(data.settings !== undefined
						? {
								settings: data.settings.map((entry) => ({
									key: entry.key,
									value: entry.value as Prisma.InputJsonValue,
								})),
							}
						: {}),
					...(data.photoUrl !== undefined ? { photoUrl: data.photoUrl } : {}),
					...(data.photoThumbnailUrl !== undefined ? { photoThumbnailUrl: data.photoThumbnailUrl } : {}),
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			if (isUniqueConstraintError(error)) {
				throw error
			}
			throw new RepositoryError('Failed to update user profile', error)
		}
	}

	async updatePassword(id: string, passwordHash: string): Promise<void> {
		try {
			await this.requireActiveUser(id)

			await this.prisma.user.update({
				where: { id },
				data: { passwordHash, sessionsRevokedAt: new Date() },
			})
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to update user password', error)
		}
	}

	async updateLastLoginDevice(id: string, device: string): Promise<void> {
		try {
			await this.requireActiveUser(id)
			await this.prisma.user.update({
				where: { id },
				data: { lastLoginDevice: device },
			})
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to update last login device', error)
		}
	}

	/**
	 * Atualiza a senha, revoga sessões e consome o challenge de e-mail numa única escrita
	 * (fluxo forgot/reset — evita token reutilizável se o clear falhar depois).
	 */
	/** `confirmsEmail`: conta sem senha e sem e-mail confirmado. O link prova o e-mail, e o vínculo Google anterior cai. */
	async updatePasswordClearingEmailChallenge(id: string, passwordHash: string, confirmsEmail = false): Promise<void> {
		try {
			await this.requireActiveUser(id)

			await this.prisma.user.update({
				where: { id },
				data: {
					passwordHash,
					sessionsRevokedAt: new Date(),
					emailTokenHash: null,
					emailTokenPurpose: null,
					emailTokenExpiresAt: null,
					...(confirmsEmail && { emailVerifiedAt: new Date(), googleLinkedAt: null, googleSub: null }),
				},
			})
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to update user password', error)
		}
	}

	async setEmailChallenge(
		id: string,
		data: {
			tokenHash: string
			purpose: string
			expiresAt: Date
			pendingEmail?: string | null
		}
	): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: {
					emailTokenHash: data.tokenHash,
					emailTokenPurpose: data.purpose,
					emailTokenExpiresAt: data.expiresAt,
					...(data.pendingEmail !== undefined ? { pendingEmail: data.pendingEmail } : {}),
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to set email challenge', error)
		}
	}

	/** Devolve o desafio de `previous`, só se o atual ainda for `currentHash`: um pedido mais novo não é sobrescrito. */
	async restoreEmailChallenge(
		currentHash: string,
		previous: Pick<
			UserEntity,
			'id' | 'emailTokenHash' | 'emailTokenPurpose' | 'emailTokenExpiresAt' | 'pendingEmail'
		>
	): Promise<void> {
		try {
			await this.prisma.user.updateMany({
				where: { id: previous.id, emailTokenHash: currentHash },
				data: {
					emailTokenHash: previous.emailTokenHash,
					emailTokenPurpose: previous.emailTokenPurpose,
					emailTokenExpiresAt: previous.emailTokenExpiresAt,
					pendingEmail: previous.pendingEmail,
				},
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to restore email challenge', error)
		}
	}

	async clearEmailChallenge(id: string, extra?: { pendingEmail?: null }): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: {
					emailTokenHash: null,
					emailTokenPurpose: null,
					emailTokenExpiresAt: null,
					...(extra?.pendingEmail === null ? { pendingEmail: null } : {}),
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to clear email challenge', error)
		}
	}

	async markEmailVerified(id: string): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: {
					emailVerifiedAt: new Date(),
					emailTokenHash: null,
					emailTokenPurpose: null,
					emailTokenExpiresAt: null,
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to mark email verified', error)
		}
	}

	async clearEmailVerified(id: string): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: { emailVerifiedAt: null },
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to clear email verified', error)
		}
	}

	/** Clears pending email change tokens and pendingEmail. */
	async clearEmailChangeChallenge(id: string): Promise<UserEntity> {
		return this.clearEmailChallenge(id, { pendingEmail: null })
	}

	async linkGoogle(id: string, googleSub: string): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: { googleLinkedAt: new Date(), googleSub, googleUnlinkedAt: null },
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to link Google account', error)
		}
	}

	/** Completa um vínculo anterior ao campo `googleSub`. */
	async rememberGoogleSub(id: string, googleSub: string): Promise<void> {
		try {
			await this.prisma.user.update({ where: { id }, data: { googleSub } })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to store Google account id', error)
		}
	}

	/** Cota padrão mais o espaço comprado. */
	async findStorageQuotaBytes(id: string): Promise<number> {
		try {
			const user = await this.prisma.user.findUnique({ where: { id }, select: { extraStorageMb: true } })
			return storageQuotaBytes(user?.extraStorageMb ?? 0)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to read storage quota', error)
		}
	}

	/** Chame dentro de transação: a soma parte do valor lido, e o Mongo recusa a segunda gravação simultânea. */
	async addExtraStorage(id: string, deltaMb: number): Promise<void> {
		try {
			const user = await this.prisma.user.findUnique({ where: { id }, select: { extraStorageMb: true } })
			const extraStorageMb = Math.max(0, (user?.extraStorageMb ?? 0) + deltaMb)
			await this.prisma.user.updateMany({ where: { id }, data: { extraStorageMb } })
		} catch (error: unknown) {
			throw new RepositoryError('Failed to update extra storage', error)
		}
	}

	async listAdmins(): Promise<UserEntity[]> {
		try {
			const rows = await this.prisma.user.findMany({ where: activeWhere({ role: 'ADMIN' }) })
			return rows.map((row) => mapUser(row)).filter(({ bannedAt }) => bannedAt === null)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list admins', error)
		}
	}

	/** Bane ou desfaz o banimento. Vale também para conta no prazo de exclusão. Banir derruba todas as sessões. */
	async setBannedAt(id: string, bannedAt: Date | null): Promise<void> {
		try {
			await this.prisma.user.update({
				where: { id },
				data: { bannedAt, ...(bannedAt ? { sessionsRevokedAt: bannedAt } : {}) },
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to update account ban', error)
		}
	}

	async unlinkGoogle(id: string): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: { googleLinkedAt: null, googleSub: null, googleUnlinkedAt: new Date() },
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to unlink Google account', error)
		}
	}

	async applyPendingEmail(id: string, newEmail: string): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const user = await this.prisma.user.update({
				where: { id },
				data: {
					email: newEmail.toLowerCase(),
					emailVerifiedAt: new Date(),
					pendingEmail: null,
					emailTokenHash: null,
					emailTokenPurpose: null,
					emailTokenExpiresAt: null,
					/** Email change breaks Google match-by-email — always clear link. */
					googleLinkedAt: null,
					googleSub: null,
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			if (isUniqueConstraintError(error)) {
				throw error
			}
			throw new RepositoryError('Failed to apply pending email', error)
		}
	}

	async findByEmailTokenHash(tokenHash: string): Promise<UserEntity | null> {
		try {
			const user = await this.prisma.user.findFirst({
				where: activeWhere({ emailTokenHash: tokenHash }),
			})
			return user ? mapUser(user) : null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to find user by email token', error)
		}
	}

	/**
	 * Quarentena reversível: marca `deletedAt` (primeira solicitação) e revoga sessões.
	 * Não anonimiza nem altera senha/Google.
	 */
	async softDeleteQuarantine(id: string): Promise<UserEntity> {
		try {
			await this.requireActiveUser(id)
			const now = new Date()
			const user = await this.prisma.user.update({
				where: { id },
				data: {
					deletedAt: now,
					sessionsRevokedAt: now,
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to quarantine user', error)
		}
	}

	/** Cancela quarentena (CANCELAR exclusão). */
	async clearDeletedAt(id: string): Promise<UserEntity> {
		try {
			const existing = await this.findByIdIncludingDeleted(id)
			if (!existing?.deletedAt) {
				throw new NotFoundError('User not found')
			}
			const user = await this.prisma.user.update({
				where: { id },
				data: { deletedAt: null },
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			throw new RepositoryError('Failed to restore user from quarantine', error)
		}
	}

	/**
	 * Soft-delete com anonimização (PRIV-M06): libera unique de email/nickname.
	 * Usado no hard delete após quarentena (cron) — aceita usuário já soft-deleted.
	 */
	async anonymizeAndSoftDelete(id: string, passwordHash: string): Promise<UserEntity> {
		try {
			const existing = await this.findByIdIncludingDeleted(id)
			if (!existing) {
				throw new NotFoundError('User not found')
			}
			const now = new Date()
			const user = await this.prisma.user.update({
				where: { id },
				data: {
					email: `deleted_${id}@invalid.local`,
					nickname: anonymizedNickname(id),
					name: null,
					photoUrl: null,
					photoThumbnailUrl: null,
					passwordHash,
					googleLinkedAt: null,
					googleSub: null,
					googleUnlinkedAt: null,
					settings: [],
					dateOfBirth: null,
					ageVerifiedAt: null,
					lastLoginDevice: null,
					deletedAt: existing.deletedAt ?? now,
					sessionsRevokedAt: now,
				},
			})
			return mapUser(user)
		} catch (error: unknown) {
			if (error instanceof NotFoundError) {
				throw error
			}
			if (isUniqueConstraintError(error)) {
				throw error
			}
			throw new RepositoryError('Failed to anonymize and delete user', error)
		}
	}

	/** Owners em quarentena ou hard-deleted (qualquer `deletedAt` set) — ocultar conteúdo. */
	async listIdsWithDeletedAt(): Promise<string[]> {
		try {
			const users = await this.prisma.user.findMany({
				where: { deletedAt: { not: null } },
				select: { id: true },
			})
			return users.map((user) => user.id)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list quarantined users', error)
		}
	}

	/** Contas em quarentena elegíveis a hard purge (`deletedAt` anterior ao cutoff). */
	async listIdsDeletedBefore(cutoff: Date): Promise<string[]> {
		try {
			const users = await this.prisma.user.findMany({
				where: { deletedAt: { not: null, lt: cutoff } },
				select: { id: true },
				orderBy: { deletedAt: 'asc' },
			})
			return users.map((user) => user.id)
		} catch (error: unknown) {
			throw new RepositoryError('Failed to list users for hard purge', error)
		}
	}
}
