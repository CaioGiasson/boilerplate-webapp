import { FEATURE_FLAGS } from '@/managers/FeatureFlag.manager'
import * as FeatureFlagManager from '@/managers/FeatureFlag.manager'
import AppealModeration from '@/useCases/appealModeration.usecase'
import DecideModeration from '@/useCases/decideModeration.usecase'
import GetModerationAppeal from '@/useCases/getModerationAppeal.usecase'
import ReportContent from '@/useCases/reportContent.usecase'
import type CreateNotification from '@/useCases/createNotification.usecase'
import { signAppealToken } from '@/utils/appealToken'
import { isSafeInAppLink } from '@/utils/safeInAppLink'
import { buildUser } from '../factories'
import { mockPrismaRuntime } from '../helpers/mockDbCommander'

jest.mock('@/managers/Log.manager', () => ({
	__esModule: true,
	default: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}))

const ADMIN_ID = 'a'.repeat(24)
const OWNER_ID = 'b'.repeat(24)
const REPORTER_ID = 'c'.repeat(24)
const CASE_ID = 'd'.repeat(24)
const UPDATED_AT = new Date('2026-12-01T00:00:00.000Z')

type Row = Record<string, unknown>

const createNotification = { run: jest.fn() }
const emailService = { send: jest.fn(), healthcheck: jest.fn() }

/** Banco falso com um caso só; `record` devolve o que foi gravado nele. */
function fakeDb({ record = null as Row | null, owner = {} as object, enabled = true, reported = false } = {}) {
	const state: { record: Row | null } = {
		record: record && { id: CASE_ID, ownerId: OWNER_ID, updatedAt: UPDATED_AT, decisions: [], ...record },
	}
	const audit: Row[] = []
	const users = [
		buildUser({ id: ADMIN_ID, role: 'ADMIN' }),
		buildUser({ id: OWNER_ID, emailVerifiedAt: UPDATED_AT, ...owner }),
		buildUser({ id: REPORTER_ID, emailVerifiedAt: UPDATED_AT }),
	]
	const find = jest.fn(async ({ where }: { where: object }) => {
		const filter = JSON.stringify(where)
		return users.find(({ id }) => filter.includes(id)) ?? null
	})
	const userUpdate = jest.fn()
	const reportCreate = jest.fn()
	const sessionsDeleted = jest.fn().mockResolvedValue({ count: 1 })
	mockPrismaRuntime({
		user: { findFirst: find, findUnique: find, update: userUpdate },
		moderationCase: {
			findUnique: jest.fn(async () => state.record),
			create: jest.fn(async ({ data }: { data: Row }) => {
				state.record = { id: CASE_ID, updatedAt: UPDATED_AT, decisions: [], ...data }
				return state.record
			}),
			update: jest.fn(async ({ data }: { data: Row }) => Object.assign(state.record as Row, data)),
		},
		contentReport: { findUnique: jest.fn(async () => (reported ? { id: 'r' } : null)), create: reportCreate },
		subscription: { updateMany: jest.fn() },
		activeSession: { deleteMany: sessionsDeleted },
		auditEvent: { create: jest.fn(async ({ data }: { data: Row }) => audit.push(data)) },
	})
	jest.spyOn(FeatureFlagManager, 'isFeatureActive').mockImplementation(
		async (key) => key === FEATURE_FLAGS.MODERATION_ENABLED && enabled
	)
	return { state, audit, userUpdate, reportCreate, sessionsDeleted }
}

const decide = (decision: 'remove' | 'dismiss' | 'restore' | 'uphold', extra: object = {}) =>
	new DecideModeration(createNotification as unknown as CreateNotification, emailService as never).run({
		adminId: ADMIN_ID,
		contentType: 'account',
		contentId: OWNER_ID,
		decision,
		reason: ' Golpe ',
		...extra,
	})

const report = () =>
	new ReportContent().run({ reporterId: REPORTER_ID, contentType: 'account', contentId: OWNER_ID, reason: 'spam' })

beforeEach(() => {
	process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters'
	createNotification.run.mockReset().mockResolvedValue({})
	emailService.send.mockReset().mockResolvedValue(undefined)
})

describe('decidir', () => {
	it('banir sem denúncia derruba as sessões, audita e avisa com o link do recurso', async () => {
		const { state, audit, userUpdate, sessionsDeleted } = fakeDb()
		await expect(decide('remove')).resolves.toEqual({ status: 'removed' })

		expect(state.record).toMatchObject({ status: 'removed', ownerId: OWNER_ID })
		expect(userUpdate).toHaveBeenCalledWith({
			where: { id: OWNER_ID },
			data: { bannedAt: expect.any(Date), sessionsRevokedAt: expect.any(Date) },
		})
		expect(sessionsDeleted).toHaveBeenCalled()
		expect(audit).toEqual([
			expect.objectContaining({ action: 'admin.moderation_removed', actorId: ADMIN_ID, targetUserId: OWNER_ID }),
		])
		const [notification] = createNotification.run.mock.calls[0]
		expect(notification.text).toContain('Golpe')
		expect(isSafeInAppLink(notification.link)).toBe(true)
		expect(emailService.send.mock.calls[0][0].text).toContain('/appeal?token=')
	})

	it('avisa também quem está no prazo de exclusão', async () => {
		fakeDb({ owner: { deletedAt: new Date() } })
		await decide('remove')
		expect(emailService.send).toHaveBeenCalledTimes(1)
	})

	it('desfazer libera a conta e avisa sem link; dispensar não avisa ninguém', async () => {
		const removed = fakeDb({ record: { status: 'upheld' } })
		await decide('restore')
		expect(removed.userUpdate).toHaveBeenCalledWith({ where: { id: OWNER_ID }, data: { bannedAt: null } })
		expect(createNotification.run.mock.calls[0][0].link).toBeUndefined()

		createNotification.run.mockClear()
		emailService.send.mockClear()
		const open = fakeDb({ record: { status: 'open' } })
		await expect(decide('dismiss')).resolves.toEqual({ status: 'dismissed' })
		expect(open.userUpdate).not.toHaveBeenCalled()
		expect(createNotification.run).not.toHaveBeenCalled()
		expect(emailService.send).not.toHaveBeenCalled()
	})

	it('falha no aviso não derruba a decisão', async () => {
		fakeDb()
		createNotification.run.mockRejectedValue(new Error('push'))
		emailService.send.mockRejectedValue(new Error('smtp'))
		await expect(decide('remove')).resolves.toEqual({ status: 'removed' })
	})

	it.each([
		['remover o que já está removido', 'removed', 'remove'],
		['negar recurso que não existe', 'removed', 'uphold'],
		['dispensar o que está removido', 'appealed', 'dismiss'],
		['desfazer sem remoção', 'open', 'restore'],
	] as const)('recusa %s', async (_case, status, decision) => {
		const { userUpdate } = fakeDb({ record: { status } })
		await expect(decide(decision)).rejects.toMatchObject({ code: 'CASE_CHANGED' })
		expect(userUpdate).not.toHaveBeenCalled()
	})

	it('recusa se o caso mudou depois de aberto na tela', async () => {
		fakeDb({ record: { status: 'open' } })
		await expect(decide('remove', { seenAt: new Date(0) })).rejects.toMatchObject({ code: 'CASE_CHANGED' })
		await expect(decide('remove', { seenAt: UPDATED_AT })).resolves.toEqual({ status: 'removed' })
	})

	it('exige motivo, admin, módulo ligado e alvo que não seja admin', async () => {
		fakeDb()
		await expect(decide('remove', { reason: '  ' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
		await expect(decide('remove', { adminId: REPORTER_ID })).rejects.toMatchObject({ code: 'FORBIDDEN' })
		fakeDb({ owner: { role: 'ADMIN' } })
		await expect(decide('remove')).rejects.toMatchObject({ code: 'ADMIN_NOT_BANNABLE' })
		fakeDb({ enabled: false })
		await expect(decide('remove')).rejects.toMatchObject({ code: 'MODERATION_DISABLED' })
	})
})

describe('denunciar', () => {
	it('abre o caso, e reabre o que foi dispensado', async () => {
		const fresh = fakeDb()
		await report()
		expect(fresh.state.record).toMatchObject({ status: 'open', ownerId: OWNER_ID })
		expect(fresh.reportCreate).toHaveBeenCalledTimes(1)

		const dismissed = fakeDb({ record: { status: 'dismissed' } })
		await report()
		expect(dismissed.state.record?.status).toBe('open')

		const removed = fakeDb({ record: { status: 'removed' } })
		await report()
		expect(removed.state.record?.status).toBe('removed')
	})

	it('recusa repetida, conteúdo próprio, e-mail não confirmado e módulo desligado', async () => {
		fakeDb({ record: { status: 'open' }, reported: true })
		await expect(report()).rejects.toMatchObject({ code: 'ALREADY_REPORTED' })
		const own = { reporterId: OWNER_ID, contentType: 'account', contentId: OWNER_ID, reason: 'spam' } as const
		fakeDb()
		await expect(new ReportContent().run(own)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
		fakeDb({ owner: { emailVerifiedAt: null } })
		await expect(new ReportContent().run({ ...own, contentId: REPORTER_ID })).rejects.toMatchObject({
			code: 'EMAIL_NOT_VERIFIED',
		})
		fakeDb({ enabled: false })
		await expect(report()).rejects.toMatchObject({ code: 'MODERATION_DISABLED' })
	})
})

describe('recurso', () => {
	const token = () => signAppealToken('account', OWNER_ID)

	it('vale uma vez por remoção, mesmo com o módulo desligado', async () => {
		const { state, audit } = fakeDb({ record: { status: 'removed' }, enabled: false })
		await new AppealModeration().run({ token: await token(), text: ' Foi engano ' })
		expect(state.record).toMatchObject({ status: 'appealed', appealText: 'Foi engano' })
		expect(audit).toEqual([expect.objectContaining({ action: 'user.moderation_appealed', actorId: OWNER_ID })])
		await expect(new AppealModeration().run({ token: await token(), text: 'De novo' })).rejects.toMatchObject({
			code: 'APPEAL_CLOSED',
		})
	})

	it('mostra o motivo sem dizer quem decidiu, e esconde denúncia em análise', async () => {
		const decisions = [{ decision: 'remove', reason: 'Golpe', adminId: ADMIN_ID, createdAt: UPDATED_AT }]
		fakeDb({ record: { contentType: 'account', status: 'removed', decisions, appealText: null } })
		const view = await new GetModerationAppeal().run({ token: await token() })
		expect(view).toEqual({
			contentType: 'account',
			status: 'removed',
			reason: 'Golpe',
			decidedAt: UPDATED_AT.toISOString(),
			appealText: null,
		})

		fakeDb({ record: { contentType: 'account', status: 'open', decisions, appealText: 'antigo' } })
		await expect(new GetModerationAppeal().run({ token: await token() })).resolves.toMatchObject({
			status: 'dismissed',
			reason: null,
			appealText: null,
		})
	})

	it('recusa link adulterado', async () => {
		fakeDb({ record: { status: 'removed' } })
		await expect(new GetModerationAppeal().run({ token: `${await token()}x` })).rejects.toMatchObject({
			code: 'INVALID_APPEAL_LINK',
		})
	})
})
