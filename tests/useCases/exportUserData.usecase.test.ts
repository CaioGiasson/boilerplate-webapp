import ExportUserData from '@/useCases/exportUserData.usecase'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'
import { NotFoundError } from '@/errors'

describe('ExportUserData', () => {
	it('exporta perfil público e arquivos do titular', async () => {
		const user = {
			id: 'user-1',
			name: 'Ada',
			nickname: 'ada',
			email: 'ada@example.com',
			passwordHash: 'hash',
			photoUrl: null,
			settings: [],
			acceptedTermsAt: null,
			acceptedPrivacyAt: null,
			termsVersion: null,
			privacyVersion: null,
			createdAt: new Date('2026-08-19T00:00:00.000Z'),
			updatedAt: new Date('2026-08-19T00:00:00.000Z'),
			deletedAt: null,
			sessionsRevokedAt: null,
		}
		const file = {
			id: 'file-1',
			key: 'avatars/user-1/photo.jpg',
			url: 'https://cdn.example.com/photo.jpg',
			category: 'avatar',
			mimeType: 'image/jpeg',
			sizeBytes: 1024,
			createdAt: new Date('2026-08-19T00:00:00.000Z'),
		}

		const aiLog = {
			id: 'log-1',
			userId: 'user-1',
			contextId: null,
			query: 'summarize',
			vendor: null,
			model: 'gpt-5.4-mini',
			prompt: 'texto',
			response: 'resumo',
			tokenCost: 42,
			latencyMs: null,
			createdAt: new Date('2026-08-20T00:00:00.000Z'),
		}

		const notification = {
			id: 'n1',
			userId: 'user-1',
			type: 'TEST',
			title: 'Título',
			text: 'Texto',
			link: '/notifications',
			readAt: null,
			createdAt: new Date('2026-08-21T00:00:00.000Z'),
		}
		const pushSubscription = {
			id: 'sub-1',
			userId: 'user-1',
			endpoint: 'https://push.example.com/secret-endpoint',
			p256dh: 'secret-p256dh',
			auth: 'secret-auth',
			createdAt: new Date('2026-08-22T00:00:00.000Z'),
		}

		const auditEvent = {
			id: 'a1',
			action: 'user.password_changed',
			actorType: 'user',
			actorId: 'user-1',
			targetUserId: 'user-1',
			metadata: null,
			ip: '203.0.113.7',
			requestId: 'req-12345678',
			createdAt: new Date('2026-08-23T00:00:00.000Z'),
		}
		const adminActed = { ...auditEvent, id: 'a2', actorType: 'admin', actorId: 'admin-9', ip: '198.51.100.9' }
		const dismissed = { ...adminActed, id: 'a3', action: 'admin.moderation_dismissed' }

		mockPrismaRuntime({
			user: {
				findFirst: jest.fn(async () => user),
			},
			auditEvent: {
				findMany: jest.fn(async () => [auditEvent, adminActed, dismissed]),
			},
			file: {
				findMany: jest.fn(async () => [file]),
			},
			aiLog: {
				findMany: jest.fn(async () => [aiLog]),
			},
			notification: {
				findMany: jest.fn(async () => [notification]),
			},
			pushSubscription: {
				findMany: jest.fn(async () => [pushSubscription]),
			},
			moderationCase: {
				findMany: jest.fn(async () => [
					{
						contentType: 'account',
						status: 'appealed',
						decisions: [
							{
								decision: 'dismiss',
								reason: 'nota interna',
								adminId: 'admin-9',
								createdAt: user.createdAt,
							},
							{ decision: 'remove', reason: 'Golpe', adminId: 'admin-9', createdAt: user.createdAt },
						],
						appealText: 'Foi engano',
						createdAt: user.createdAt,
					},
					{ contentType: 'account', status: 'open', decisions: [], createdAt: user.createdAt },
				]),
			},
			subscription: {
				findUnique: jest.fn(async () => ({ customerId: 'cus_secret', planKey: 'plus', status: 'active' })),
			},
			purchase: {
				findMany: jest.fn(async () => [
					{
						id: 'p1',
						userId: 'user-1',
						productKey: 'storage_10gb',
						amountCents: 1990,
						currency: 'brl',
						status: 'paid',
						refundedCents: 0,
						checkoutSessionId: 'cs_secret',
						paymentIntentId: 'pi_secret',
						createdAt: user.createdAt,
						paidAt: user.createdAt,
					},
				]),
			},
			contentReport: {
				findMany: jest.fn(async () => [
					{ id: 'r1', caseId: 'c9', reason: 'spam', details: null, createdAt: user.createdAt },
				]),
			},
		})

		const result = await new ExportUserData().run({ userId: 'user-1' })

		expect(result.purchases).toEqual([
			expect.objectContaining({ productKey: 'storage_10gb', amountCents: 1990, status: 'paid' }),
		])
		expect(result.subscription).toMatchObject({ planKey: 'plus', active: true })
		expect(JSON.stringify(result)).not.toContain('cus_secret')
		expect(JSON.stringify(result.purchases)).not.toContain('_secret')
		expect(result.user).toEqual({
			id: 'user-1',
			name: 'Ada',
			nickname: 'ada',
			email: 'ada@example.com',
			photoUrl: null,
			photoThumbnailUrl: null,
			settings: [],
			emailVerifiedAt: null,
			pendingEmail: null,
			emailChallenge: 'none',
			hasPassword: true,
			googleLinked: false,
			role: 'USER',
		})
		expect(result.files).toEqual([
			{
				id: 'file-1',
				key: 'avatars/user-1/photo.jpg',
				url: 'https://cdn.example.com/photo.jpg',
				thumbnailUrl: null,
				category: 'avatar',
				mimeType: 'image/jpeg',
				sizeBytes: 1024,
				createdAt: '2026-08-19T00:00:00.000Z',
			},
		])
		expect(result.auditEvents).toEqual([
			{
				id: 'a1',
				action: 'user.password_changed',
				asActor: true,
				asTarget: true,
				ip: '203.0.113.7',
				createdAt: '2026-08-23T00:00:00.000Z',
			},
			{
				id: 'a2',
				action: 'user.password_changed',
				asActor: false,
				asTarget: true,
				ip: null,
				createdAt: '2026-08-23T00:00:00.000Z',
			},
		])
		expect(JSON.stringify(result)).not.toMatch(/admin-9|198\.51|nota interna|dismissed/)
		// Denúncia ainda sem decisão não aparece para o denunciado.
		expect(result.moderation).toEqual([
			{
				contentType: 'account',
				status: 'appealed',
				decisions: [{ decision: 'remove', reason: 'Golpe', createdAt: '2026-08-19T00:00:00.000Z' }],
				appealText: 'Foi engano',
				createdAt: '2026-08-19T00:00:00.000Z',
			},
		])
		expect(result.reportsMade).toEqual([
			{ id: 'r1', reason: 'spam', details: null, createdAt: '2026-08-19T00:00:00.000Z' },
		])
		expect(result.notifications).toEqual([
			{
				id: 'n1',
				type: 'TEST',
				title: 'Título',
				text: 'Texto',
				link: '/notifications',
				read: false,
				createdAt: '2026-08-21T00:00:00.000Z',
			},
		])
		expect(result.pushSubscriptions).toEqual([{ id: 'sub-1', createdAt: '2026-08-22T00:00:00.000Z' }])
		// Endpoint e chaves do aparelho nunca saem na exportação.
		expect(JSON.stringify(result)).not.toMatch(/secret-endpoint|secret-p256dh|secret-auth/)
		expect(result.aiLogs).toEqual([
			{
				id: 'log-1',
				query: 'summarize',
				vendor: null,
				model: 'gpt-5.4-mini',
				prompt: 'texto',
				response: 'resumo',
				tokenCost: 42,
				createdAt: '2026-08-20T00:00:00.000Z',
			},
		])
	})

	it('falha se o usuário não existe', async () => {
		mockPrismaRuntime({
			user: { findFirst: jest.fn(async () => null) },
			file: { findMany: jest.fn() },
			aiLog: { findMany: jest.fn() },
			notification: { findMany: jest.fn() },
			pushSubscription: { findMany: jest.fn() },
		})

		await expect(new ExportUserData().run({ userId: 'missing' })).rejects.toThrow(NotFoundError)
	})
})
