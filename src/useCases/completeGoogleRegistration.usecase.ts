import { DEFAULT_LOCALE, type AppLocale } from '@/constants/texts'
import LogManager from '@/managers/Log.manager'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import ActiveSessionRepository from '@/repositories/ActiveSession.repository'
import UserRepository, { isUniqueConstraintError, type PublicUser } from '@/repositories/User.repository'
import SettingsManager, { SETTINGS_KEYS, type SettingEntry } from '@/managers/Settings.manager'
import { ConflictError, UnauthorizedError, ValidationError } from '@/errors'
import { getJwtTtlSeconds } from '@/config/env'
import { LEGAL_VERSIONS } from '@/constants/legal'
import { PROFILE_PHOTO_MIME_TYPES } from '@/useCases/uploadUserPhoto.usecase'
import FileManager from '@/services/Storage/File.manager'
import RemoteFetchService from '@/services/Storage/RemoteFetch.service'
import { allocateGoogleNickname } from '@/utils/googleNickname'
import { verifyGoogleOAuthPendingToken, type GoogleOAuthPendingClaims } from '@/utils/googleOAuthCookies'
import { toPublicUserWithSignedPhoto } from '@/utils/publicUserAccess'
import { validateAdultBirthDate } from '@/utils/ageGate'
import { resolveSessionDeviceId, signSessionToken } from '@/utils/session'
import { assertCanSignIn } from '@/useCases/shared/loginRestriction'
import { safeReturnUrl } from '@/utils/safeReturnUrl'
import { runTransactionThenStorage, type RootPrismaClient } from '@/utils/workUnitPhases'

type Input = {
	birthDate: string
	acceptedTerms: boolean
	acceptedPrivacy: boolean
	pendingCookie?: string | null
	deviceCookie?: string | null
	/** Navegador e sistema, para a lista de sessões (`describeDevice`). */
	deviceName?: string | null
	/** Idioma da tela do cadastro: vira a preferência da conta. */
	locale?: AppLocale
}

type Output = {
	user: PublicUser
	token: string
	ttlSeconds: number
	device: string
	returnUrl: string
}

export default class CompleteGoogleRegistration extends UseCaseMasterPort<Input, Output> {
	constructor(private readonly remoteFetchService = new RemoteFetchService()) {
		super()
	}

	/** Duas fases (ADR-007): a foto vem da rede e pode demorar mais que o limite de 5 s de uma `$transaction`. */
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.pendingCookie?.trim()) {
			throw new UnauthorizedError('Missing Google registration session')
		}
		if (input.acceptedTerms !== true) {
			throw new ValidationError('Terms of use must be accepted')
		}
		if (input.acceptedPrivacy !== true) {
			throw new ValidationError('Privacy policy must be accepted')
		}
		if (!input.birthDate?.trim()) {
			throw new ValidationError('Birth date is required')
		}
		const birthCheck = validateAdultBirthDate(input.birthDate.trim())
		if (!birthCheck.ok) {
			if (birthCheck.reason === 'underage') {
				throw new ValidationError('You must be at least 18 years old')
			}
			throw new ValidationError('Invalid birth date')
		}
	}

	async execute(input: Input): Promise<Output> {
		const pending = await verifyGoogleOAuthPendingToken(input.pendingCookie!.trim())
		if (pending.flow !== 'register') {
			throw new UnauthorizedError('Invalid Google registration session')
		}

		const register = () =>
			runTransactionThenStorage({
				transactionPhase: (injectables) => this.register(input, pending, injectables),
				storagePhase: async (root, { user, isNew, session }) => {
					const avatar =
						isNew && pending.picture
							? await this.importAvatarBestEffort(user.id, pending.picture, root)
							: null
					return {
						user: await toPublicUserWithSignedPhoto(avatar ? { ...user, ...avatar } : user),
						...session,
					}
				},
			})

		try {
			return await register()
		} catch (error: unknown) {
			if (!isUniqueConstraintError(error)) throw error
		}

		// Outra requisição criou a conta ou pegou o nickname. A violação aborta a transação, então o caminho é uma nova.
		try {
			return await register()
		} catch (error: unknown) {
			if (isUniqueConstraintError(error)) throw new ConflictError('Could not complete registration')
			throw error
		}
	}

	private async register(input: Input, pending: GoogleOAuthPendingClaims, injectables: Injectables) {
		const birthCheck = validateAdultBirthDate(input.birthDate.trim())
		if (!birthCheck.ok) {
			throw new ValidationError('Invalid birth date')
		}

		const userRepository = new UserRepository(injectables.prisma)
		const existing = await userRepository.findByEmail(pending.email)
		if (!existing) await assertCanSignIn(null, injectables.prisma)
		if (existing) {
			// Outra requisição criou a conta: entra nela só se já tem este Google. O vínculo fica com o callback e a tela de senha.
			if (!existing.googleLinkedAt || existing.googleSub !== pending.googleSub) {
				throw new ConflictError('Could not complete registration')
			}
			await assertCanSignIn(existing, injectables.prisma)
			const session = await this.mintSession(existing, input, pending.returnUrl, injectables)
			return { user: existing, isNew: false, session }
		}

		const nickname = await allocateGoogleNickname(pending.email, async (candidate) => {
			const taken = await userRepository.findByNickname(candidate)
			return Boolean(taken)
		})

		const acceptedAt = new Date()
		const user = await userRepository.create({
			nickname,
			email: pending.email,
			passwordHash: null,
			name: pending.name?.trim() || nickname,
			photoUrl: null,
			googleLinkedAt: acceptedAt,
			googleSub: pending.googleSub,
			emailVerifiedAt: pending.emailVerified ? acceptedAt : null,
			settings: defaultSettings(input.locale),
			acceptedTermsAt: acceptedAt,
			acceptedPrivacyAt: acceptedAt,
			termsVersion: LEGAL_VERSIONS.terms,
			privacyVersion: LEGAL_VERSIONS.privacy,
			dateOfBirth: birthCheck.date,
			ageVerifiedAt: acceptedAt,
		})
		const session = await this.mintSession(user, input, pending.returnUrl, injectables)
		return { user, isNew: true, session }
	}

	private async mintSession(
		user: Awaited<ReturnType<UserRepository['create']>>,
		input: Input,
		returnUrl: string,
		injectables: Injectables
	): Promise<Omit<Output, 'user'>> {
		const device = resolveSessionDeviceId(input.deviceCookie)
		const { token, jti, exp } = await signSessionToken({
			userId: user.id,
			device,
		})

		const activeSessionRepository = new ActiveSessionRepository(injectables.prisma)
		await activeSessionRepository.create({
			userId: user.id,
			jti,
			device,
			deviceName: input.deviceName,
			exp,
		})

		const userRepository = new UserRepository(injectables.prisma)
		await userRepository.updateLastLoginDevice(user.id, device)

		return {
			token,
			ttlSeconds: getJwtTtlSeconds(),
			device,
			returnUrl: safeReturnUrl(returnUrl),
		}
	}

	private async importAvatarBestEffort(
		ownerId: string,
		pictureUrl: string,
		root: RootPrismaClient
	): Promise<{ photoUrl: string; photoThumbnailUrl: string } | null> {
		try {
			const remote = await this.remoteFetchService.fetchImage(pictureUrl)
			if (!PROFILE_PHOTO_MIME_TYPES.includes(remote.mimeType as (typeof PROFILE_PHOTO_MIME_TYPES)[number])) {
				return null
			}
			const fileManager = FileManager.create(root)
			const stored = await fileManager.storeAvatar({ buffer: remote.buffer, ownerId })
			const avatar = { photoUrl: stored.url, photoThumbnailUrl: stored.thumbnailUrl }
			try {
				await new UserRepository(root).updateProfile(ownerId, avatar)
			} catch (error: unknown) {
				await fileManager.orphanByUrl(stored.url)
				throw error
			}
			return avatar
		} catch (error: unknown) {
			LogManager.error('Failed to import Google profile photo', error)
			return null
		}
	}
}

function defaultSettings(locale: AppLocale = DEFAULT_LOCALE): SettingEntry[] {
	let user = { settings: [] as SettingEntry[] }
	user = { settings: SettingsManager.set(user, SETTINGS_KEYS.DARK_MODE, false) }
	user = { settings: SettingsManager.set(user, SETTINGS_KEYS.LANGUAGE, locale) }
	return SettingsManager.list(user)
}
