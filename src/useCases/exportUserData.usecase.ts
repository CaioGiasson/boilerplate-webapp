import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import UserRepository, { toPublicUser } from '@/repositories/User.repository'
import FileRepository from '@/repositories/File.repository'
import AiLogRepository from '@/repositories/AiLog.repository'
import NotificationRepository from '@/repositories/Notification.repository'
import PushSubscriptionRepository from '@/repositories/PushSubscription.repository'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import ContentReportRepository from '@/repositories/ContentReport.repository'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import PurchaseRepository from '@/repositories/Purchase.repository'
import SubscriptionRepository from '@/repositories/Subscription.repository'
import { toPurchaseView, type PurchaseView } from '@/useCases/shared/purchaseView'
import { toSubscriptionView, type SubscriptionView } from '@/useCases/shared/subscriptionView'
import { NotFoundError, ValidationError } from '@/errors'

type Input = {
	userId: string
}

type Output = {
	exportedAt: string
	user: ReturnType<typeof toPublicUser>
	files: Array<{
		id: string
		key: string
		url: string
		thumbnailUrl: string | null
		category: string
		mimeType: string
		sizeBytes: number
		createdAt: string
	}>
	/** Ações em que o titular agiu ou foi alvo. Sem o id da outra parte (pode ser terceiro). */
	auditEvents: Array<{
		id: string
		action: string
		asActor: boolean
		asTarget: boolean
		ip: string | null
		createdAt: string
	}>
	notifications: Array<{
		id: string
		type: string
		title: string
		text: string
		link: string | null
		read: boolean
		createdAt: string
	}>
	/** Só a data de cada aparelho inscrito: endpoint e chaves identificam/permitem enviar ao aparelho e não saem. */
	pushSubscriptions: Array<{ id: string; createdAt: string }>
	/** Decisões da moderação sobre o titular, sem quem denunciou nem quem decidiu. */
	moderation: Array<{
		contentType: string
		status: string
		decisions: Array<{ decision: string; reason: string; createdAt: string }>
		appealText: string | null
		createdAt: string
	}>
	reportsMade: Array<{ id: string; reason: string; details: string | null; createdAt: string }>
	purchases: PurchaseView[]
	subscription: SubscriptionView | null
	aiLogs: Array<{
		id: string
		query: string
		vendor: string | null
		model: string
		prompt: string
		response: string
		tokenCost: number
		createdAt: string
	}>
}

export default class ExportUserData extends UseCaseMasterPort<Input, Output> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) {
			throw new ValidationError('User id is required')
		}
	}

	async execute(input: Input, injectables: Injectables): Promise<Output> {
		const userRepository = new UserRepository(injectables.prisma)
		const user = await userRepository.findById(input.userId)
		if (!user) {
			throw new NotFoundError('User not found')
		}

		const fileRepository = new FileRepository(injectables.prisma)
		const files = await fileRepository.listPublishedByOwner(user.id)
		const aiLogs = await new AiLogRepository(injectables.prisma).listByUser(user.id)
		const notifications = await new NotificationRepository(injectables.prisma).listAllByUser(user.id)
		const pushSubscriptions = await new PushSubscriptionRepository(injectables.prisma).listByUser(user.id)
		const auditEvents = await new AuditEventRepository(injectables.prisma).listByUser(user.id)

		const moderation = await new ModerationCaseRepository(injectables.prisma).listByOwner(user.id)
		const reportsMade = await new ContentReportRepository(injectables.prisma).listByReporter(user.id)
		const purchases = await new PurchaseRepository(injectables.prisma).listByUser(user.id)
		const subscription = await new SubscriptionRepository(injectables.prisma).findByUser(user.id)

		return {
			exportedAt: new Date().toISOString(),
			user: toPublicUser(user),
			files: files.map((file) => ({
				id: file.id,
				key: file.key,
				url: file.url,
				thumbnailUrl: file.thumbnailUrl ?? null,
				category: file.category,
				mimeType: file.mimeType,
				sizeBytes: file.sizeBytes,
				createdAt: file.createdAt.toISOString(),
			})),
			// Denúncia dispensada só aparece para quem a dispensou, e o IP só para quem agiu.
			auditEvents: auditEvents
				.filter((event) => event.actorId === user.id || event.action !== 'admin.moderation_dismissed')
				.map((event) => ({
					id: event.id,
					action: event.action,
					asActor: event.actorId === user.id,
					asTarget: event.targetUserId === user.id,
					ip: event.actorId === user.id ? event.ip : null,
					createdAt: event.createdAt.toISOString(),
				})),
			notifications: notifications.map((item) => ({
				id: item.id,
				type: item.type,
				title: item.title,
				text: item.text,
				link: item.link,
				read: item.readAt !== null,
				createdAt: item.createdAt.toISOString(),
			})),
			pushSubscriptions: pushSubscriptions.map((item) => ({
				id: item.id,
				createdAt: item.createdAt.toISOString(),
			})),
			// Caso sem decisão fica de fora: avisaria da denúncia antes da análise.
			moderation: moderation
				.filter((item) => item.decisions.some(({ decision }) => decision !== 'dismiss'))
				.map((item) => ({
					contentType: item.contentType,
					status: item.status === 'open' ? 'dismissed' : item.status,
					decisions: item.decisions
						.filter(({ decision }) => decision !== 'dismiss')
						.map(({ decision, reason, createdAt }) => ({
							decision,
							reason,
							createdAt: createdAt.toISOString(),
						})),
					appealText: item.appealText,
					createdAt: item.createdAt.toISOString(),
				})),
			reportsMade: reportsMade.map((item) => ({
				id: item.id,
				reason: item.reason,
				details: item.details,
				createdAt: item.createdAt.toISOString(),
			})),
			purchases: purchases.map(toPurchaseView),
			subscription: subscription && toSubscriptionView(subscription),
			aiLogs: aiLogs.map((log) => ({
				id: log.id,
				query: log.query,
				vendor: log.vendor,
				model: log.model,
				prompt: log.prompt,
				response: log.response,
				tokenCost: log.tokenCost,
				createdAt: log.createdAt.toISOString(),
			})),
		}
	}
}
