jest.mock('@/utils/publicUserAccess', () => ({
	toPublicUserWithSignedPhoto: jest.fn(async (user: import('@/repositories/User.repository').UserEntity) => ({
		id: user.id ?? 'user-1',
		name: user.name ?? null,
		nickname: user.nickname ?? 'alice',
		email: user.email ?? 'alice@example.com',
		photoUrl: null,
		settings: user.settings ?? [],
		emailVerifiedAt: user.emailVerifiedAt ?? null,
		pendingEmail: null,
		emailChallenge: 'none',
		hasPassword: false,
		googleLinked: true,
	})),
}))

jest.mock('@/utils/session', () => {
	const actual = jest.requireActual<typeof import('@/utils/session')>('@/utils/session')
	return {
		...actual,
		signSessionToken: jest.fn(async () => ({
			token: 'session-token',
			jti: 'jti-reg',
			exp: Math.floor(Date.now() / 1000) + 3600,
		})),
	}
})

jest.mock('@/repositories/ActiveSession.repository', () => {
	return jest.fn().mockImplementation(() => ({
		create: jest.fn().mockResolvedValue({ id: 'session-1' }),
	}))
})

jest.mock('@/repositories/User.repository', () => {
	const actual = jest.requireActual(
		'@/repositories/User.repository'
	) as typeof import('@/repositories/User.repository')
	return {
		__esModule: true,
		...actual,
		default: jest.fn(),
	}
})

jest.mock('@/utils/googleOAuthCookies', () => {
	const actual = jest.requireActual<typeof import('@/utils/googleOAuthCookies')>('@/utils/googleOAuthCookies')
	return {
		...actual,
		verifyGoogleOAuthPendingToken: jest.fn(async () => ({
			flow: 'register' as const,
			email: 'newuser@example.com',
			googleSub: 'google-sub',
			userId: null,
			name: 'New User',
			picture: null,
			emailVerified: true,
			returnUrl: '/welcome',
			emailChangeCancelled: false,
			googleEmailUnverified: false,
		})),
	}
})

jest.mock('@/services/Storage/File.manager', () => ({ __esModule: true, default: { create: jest.fn() } }))

import CompleteGoogleRegistration from '@/useCases/completeGoogleRegistration.usecase'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'
import { Prisma } from '@prisma/client'
import * as Db from '@/managers/Db.manager'
import { ConflictError, ValidationError } from '@/errors'
import FileManager from '@/services/Storage/File.manager'
import type RemoteFetchService from '@/services/Storage/RemoteFetch.service'
import { toPublicUserWithSignedPhoto } from '@/utils/publicUserAccess'
import UserRepository from '@/repositories/User.repository'
import { verifyGoogleOAuthPendingToken } from '@/utils/googleOAuthCookies'
import { buildUser } from '../factories'

describe('CompleteGoogleRegistration', () => {
	beforeEach(() => {
		jest.clearAllMocks()
		mockPrismaRuntime({})
		jest.spyOn(Db, 'getPrismaClient').mockReturnValue({} as never)
		jest.mocked(verifyGoogleOAuthPendingToken).mockResolvedValue({
			flow: 'register',
			email: 'newuser@example.com',
			googleSub: 'google-sub',
			userId: null,
			name: 'New User',
			picture: null,
			emailVerified: true,
			returnUrl: '/welcome',
			emailChangeCancelled: false,
			googleEmailUnverified: false,
		})
	})

	it('rejeita menor de 18', async () => {
		const useCase = new CompleteGoogleRegistration()
		await expect(
			useCase.run({
				birthDate: '2015-01-01',
				acceptedTerms: true,
				acceptedPrivacy: true,
				pendingCookie: 'pending',
			})
		).rejects.toBeInstanceOf(ValidationError)
	})

	const input = { birthDate: '1990-05-05', acceptedTerms: true, acceptedPrivacy: true, pendingCookie: 'pending' }
	const created = buildUser({
		id: 'user-new',
		email: 'newuser@example.com',
		nickname: 'newuser',
		name: 'New User',
		passwordHash: null,
		googleLinkedAt: new Date(),
		googleSub: 'google-sub',
		emailVerifiedAt: new Date(),
	})

	function mockRepository(overrides: Record<string, jest.Mock> = {}) {
		const repository = {
			findByEmail: jest.fn().mockResolvedValue(null),
			findByNickname: jest.fn().mockResolvedValue(null),
			create: jest.fn().mockResolvedValue(created),
			updateProfile: jest.fn(),
			updateLastLoginDevice: jest.fn().mockResolvedValue(undefined),
			linkGoogle: jest.fn(),
			...overrides,
		}
		;(UserRepository as unknown as jest.Mock).mockImplementation(() => repository)
		return repository
	}

	it('cria usuário Google sem senha e emite sessão', async () => {
		const repository = mockRepository()
		const result = await new CompleteGoogleRegistration().run({ ...input, locale: 'es' })

		expect(repository.create.mock.calls[0][0].settings).toContainEqual({ key: 'language', value: 'es' })

		expect(result.returnUrl).toBe('/welcome')
		expect(result.token).toBe('session-token')
		expect(result.user.email).toBe('newuser@example.com')
	})

	const uniqueError = () =>
		new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' })

	it('quando outra requisição cria a conta antes, entra nela com uma transação nova', async () => {
		const repository = mockRepository({
			findByEmail: jest.fn().mockResolvedValueOnce(null).mockResolvedValue(created),
			create: jest.fn().mockRejectedValue(uniqueError()),
		})

		await expect(new CompleteGoogleRegistration().run(input)).resolves.toMatchObject({ token: 'session-token' })
		expect(repository.create).toHaveBeenCalledTimes(1)
		expect(Db.runInTransaction).toHaveBeenCalledTimes(2)
	})

	it('com o login restrito, não cria a conta', async () => {
		const repository = mockRepository()
		mockPrismaRuntime({ featureFlag: { findFirst: jest.fn().mockResolvedValue({ value: true }) } })

		await expect(new CompleteGoogleRegistration().run(input)).rejects.toMatchObject({ code: 'LOGIN_RESTRICTED' })
		expect(repository.create).not.toHaveBeenCalled()
	})

	it('não vincula o Google a uma conta que já existe: responde conflito', async () => {
		const repository = mockRepository({
			findByEmail: jest
				.fn()
				.mockResolvedValueOnce({ ...created, googleLinkedAt: null })
				.mockResolvedValue({ ...created, googleSub: 'outra' }),
		})

		await expect(new CompleteGoogleRegistration().run(input)).rejects.toBeInstanceOf(ConflictError)
		await expect(new CompleteGoogleRegistration().run(input)).rejects.toBeInstanceOf(ConflictError)
		expect(repository.linkGoogle).not.toHaveBeenCalled()
	})

	it('responde conflito quando a violação se repete', async () => {
		mockRepository({ create: jest.fn().mockRejectedValue(uniqueError()) })
		await expect(new CompleteGoogleRegistration().run(input)).rejects.toBeInstanceOf(ConflictError)
	})

	describe('foto da conta Google', () => {
		const events: string[] = []
		const fileManager = { storeAvatar: jest.fn(), orphanByUrl: jest.fn() }
		const remote = { fetchImage: jest.fn() }
		const avatar = {
			photoUrl: 'https://cdn.example.com/a.webp',
			photoThumbnailUrl: 'https://cdn.example.com/t.webp',
		}
		const register = () => new CompleteGoogleRegistration(remote as unknown as RemoteFetchService).run(input)

		beforeEach(async () => {
			events.length = 0
			const pending = await verifyGoogleOAuthPendingToken('pending')
			jest.mocked(verifyGoogleOAuthPendingToken).mockResolvedValue({
				...pending,
				picture: 'https://lh3.example.com/a',
			})
			jest.mocked(Db.runInTransaction).mockImplementation(async (run) => {
				events.push('início da transação')
				const result = await run({ featureFlag: { findFirst: async () => null } } as never, () => undefined)
				events.push('fim da transação')
				return result
			})
			remote.fetchImage.mockImplementation(async () => {
				events.push('download')
				return { buffer: Buffer.from('png'), mimeType: 'image/png' }
			})
			fileManager.storeAvatar.mockImplementation(async () => {
				events.push('upload')
				return { url: avatar.photoUrl, thumbnailUrl: avatar.photoThumbnailUrl }
			})
			jest.mocked(FileManager.create).mockReturnValue(fileManager as unknown as FileManager)
		})

		it('é baixada e guardada depois da transação', async () => {
			const repository = mockRepository()
			await register()

			expect(events).toEqual(['início da transação', 'fim da transação', 'download', 'upload'])
			expect(repository.updateProfile).toHaveBeenCalledWith('user-new', avatar)
			expect(toPublicUserWithSignedPhoto).toHaveBeenCalledWith(expect.objectContaining(avatar))
		})

		it('se o download falha, o cadastro continua valendo', async () => {
			remote.fetchImage.mockRejectedValue(new Error('timeout'))
			const repository = mockRepository()

			await expect(register()).resolves.toMatchObject({ token: 'session-token' })
			expect(repository.updateProfile).not.toHaveBeenCalled()
		})

		it('se o perfil não é atualizado, o arquivo enviado é marcado para limpeza', async () => {
			mockRepository({ updateProfile: jest.fn().mockRejectedValue(new Error('db')) })

			await expect(register()).resolves.toMatchObject({ token: 'session-token' })
			expect(fileManager.orphanByUrl).toHaveBeenCalledWith(avatar.photoUrl)
		})

		it('não é baixada quando a conta já existia', async () => {
			mockRepository({ findByEmail: jest.fn().mockResolvedValue(created) })
			await register()
			expect(remote.fetchImage).not.toHaveBeenCalled()
		})
	})
})
