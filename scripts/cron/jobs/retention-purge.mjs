/**
 * PRIV-I03 retention purge:
 * 1. Spaces DeleteObject for File status=orphan older than 7 days
 *    Envio direto abandonado há mais de 1 dia: apaga o objeto e marca o File como orphan
 * 2. Delete SessionEvent rows with exp in the past
 * 3. Delete ActiveSession rows with exp in the past
 * 4. Users with deletedAt older than 30 days → hard purge (Spaces + anonymize + AiLog do titular)
 * 5. AiLog older than AI_LOG_RETENTION_DAYS (default 90)
 * 6. Notification older than NOTIFICATION_RETENTION_DAYS (default 180); hard purge também apaga
 *    as notificações e as assinaturas push do titular
 *    (e os dados de 2FA: segredo cifrado e códigos de recuperação)
 * 8. Job concluído > JOBS_SUCCEEDED_RETENTION_DAYS (7) e falho > JOBS_FAILED_RETENTION_DAYS (30)
 * 7. AuditEvent older than AUDIT_LOG_RETENTION_DAYS (default 365); hard purge zera o IP dos eventos do titular
 * 9. ModerationCase dispensado sem mudança no mesmo prazo do AuditEvent, com as denúncias; hard purge apaga os casos
 *    e as denúncias do titular
 *
 * Uso:
 *   npm run cron -- retention-purge --dry-run
 *   npm run cron -- retention-purge --confirm
 *   npm run cron:retention -- --dry-run
 */
import { pathToFileURL } from 'node:url'
import { createHash, randomBytes } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { DeleteObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { createS3Client, PENDING_UPLOAD_PREFIX } from '../../lib/s3Client.mjs'
import { parseCronArgs, requireDryRunOrConfirm } from '../lib/args.mjs'
import { loadRepoEnv, requiredEnv } from '../lib/env.mjs'

const ORPHAN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const PENDING_UPLOAD_MAX_AGE_MS = 24 * 60 * 60 * 1000
const ACCOUNT_QUARANTINE_MS = 30 * 24 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const DEFAULT_AI_LOG_RETENTION_DAYS = 90

const DEFAULT_NOTIFICATION_RETENTION_DAYS = 180
const DEFAULT_AUDIT_LOG_RETENTION_DAYS = 365
const DEFAULT_JOBS_SUCCEEDED_RETENTION_DAYS = 7
const DEFAULT_JOBS_FAILED_RETENTION_DAYS = 30

/**
 * @param {string | undefined} raw
 * @param {number} fallback
 */
function positiveIntegerOrDefault(raw, fallback) {
	const parsed = Number(raw)
	return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** @param {NodeJS.ProcessEnv} [env] */
export function resolveAiLogRetentionDays(env = process.env) {
	return positiveIntegerOrDefault(env.AI_LOG_RETENTION_DAYS, DEFAULT_AI_LOG_RETENTION_DAYS)
}

/** @param {NodeJS.ProcessEnv} [env] */
export function resolveJobsSucceededRetentionDays(env = process.env) {
	return positiveIntegerOrDefault(env.JOBS_SUCCEEDED_RETENTION_DAYS, DEFAULT_JOBS_SUCCEEDED_RETENTION_DAYS)
}

/** @param {NodeJS.ProcessEnv} [env] */
export function resolveJobsFailedRetentionDays(env = process.env) {
	return positiveIntegerOrDefault(env.JOBS_FAILED_RETENTION_DAYS, DEFAULT_JOBS_FAILED_RETENTION_DAYS)
}

/** @param {NodeJS.ProcessEnv} [env] */
export function resolveAuditLogRetentionDays(env = process.env) {
	return positiveIntegerOrDefault(env.AUDIT_LOG_RETENTION_DAYS, DEFAULT_AUDIT_LOG_RETENTION_DAYS)
}

/** @param {NodeJS.ProcessEnv} [env] */
export function resolveNotificationRetentionDays(env = process.env) {
	return positiveIntegerOrDefault(env.NOTIFICATION_RETENTION_DAYS, DEFAULT_NOTIFICATION_RETENTION_DAYS)
}

/**
 * Apaga o objeto principal e o thumbnail (arquivos anteriores ao pipeline de imagem não têm).
 * @param {import('@aws-sdk/client-s3').S3Client} client
 * @param {string} bucket
 * @param {{ key: string, thumbnailKey?: string | null }} file
 */
async function deleteFileObjects(client, bucket, file) {
	await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: file.key }))
	if (file.thumbnailKey) {
		await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: file.thumbnailKey }))
	}
}

/**
 * Apaga o que sobrou na área de envio. Lista o bucket, e não o banco, porque a URL de envio ainda aceita gravação por
 * alguns minutos depois de o arquivo ser publicado ou recusado.
 * @param {import('@aws-sdk/client-s3').S3Client} client
 * @param {string} bucket
 * @param {Date} cutoff
 * @param {boolean} dryRun
 */
export async function purgePendingUploads(client, bucket, cutoff, dryRun) {
	let deleted = 0
	let failed = 0
	let token
	do {
		const page = await client.send(
			new ListObjectsV2Command({ Bucket: bucket, Prefix: PENDING_UPLOAD_PREFIX, ContinuationToken: token })
		)
		for (const { Key, LastModified } of page.Contents ?? []) {
			if (!LastModified || LastModified >= cutoff) continue
			try {
				if (!dryRun) await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }))
				deleted += 1
			} catch (error) {
				failed += 1
				console.error(`Failed DeleteObject key=${Key}`, error)
			}
		}
		token = page.IsTruncated ? page.NextContinuationToken : undefined
	} while (token)
	return { deleted, failed }
}

/**
 * Apaga os casos e as denúncias deles.
 * @param {PrismaClient} prisma
 * @param {import('@prisma/client').Prisma.ModerationCaseWhereInput} where
 */
async function deleteModerationCases(prisma, where) {
	const cases = await prisma.moderationCase.findMany({ where, select: { id: true } })
	const ids = cases.map(({ id }) => id)
	await prisma.contentReport.deleteMany({ where: { caseId: { in: ids } } })
	return (await prisma.moderationCase.deleteMany({ where: { id: { in: ids } } })).count
}

/**
 * Casos dispensados e parados desde `cutoff`. Remoção em vigor fica: é o registro de por que o conteúdo está fora do ar.
 * @param {PrismaClient} prisma
 * @param {Date} cutoff
 * @param {boolean} dryRun
 */
export async function purgeDismissedCases(prisma, cutoff, dryRun) {
	const where = { status: 'dismissed', updatedAt: { lt: cutoff } }
	return dryRun ? prisma.moderationCase.count({ where }) : deleteModerationCases(prisma, where)
}

/**
 * @param {{ dryRun?: boolean, confirm?: boolean }} [flags]
 */
export async function runRetentionPurge(flags = parseCronArgs()) {
	requireDryRunOrConfirm(flags, 'npm run cron -- retention-purge --dry-run')

	loadRepoEnv()

	const endpoint = requiredEnv('SPACES_ENDPOINT')
	const bucket = requiredEnv('SPACES_BUCKET')
	const accessKeyId = requiredEnv('SPACES_ACCESS_KEY_ID')
	const secretAccessKey = requiredEnv('SPACES_SECRET_ACCESS_KEY')

	const orphanCutoff = new Date(Date.now() - ORPHAN_MAX_AGE_MS)
	const accountCutoff = new Date(Date.now() - ACCOUNT_QUARANTINE_MS)
	const now = new Date()
	const prisma = new PrismaClient()
	const client = createS3Client({ endpoint, accessKeyId, secretAccessKey })

	const summary = {
		pendingUploadsDeleted: 0,
		pendingUploadsFailed: 0,
		orphansFound: 0,
		orphansDeleted: 0,
		orphansFailed: 0,
		sessionEventsDeleted: 0,
		activeSessionsDeleted: 0,
		quarantinedAccountsFound: 0,
		quarantinedAccountsPurged: 0,
		quarantinedAccountsFailed: 0,
		aiLogsDeleted: 0,
		notificationsDeleted: 0,
		auditEventsDeleted: 0,
		moderationCasesDeleted: 0,
		jobsDeleted: 0,
		dryRun: flags.dryRun,
	}

	try {
		const pendingCutoff = new Date(Date.now() - PENDING_UPLOAD_MAX_AGE_MS)
		try {
			const pending = await purgePendingUploads(client, bucket, pendingCutoff, flags.dryRun)
			summary.pendingUploadsDeleted = pending.deleted
			summary.pendingUploadsFailed = pending.failed
		} catch (error) {
			summary.pendingUploadsFailed += 1
			console.error('Failed to purge pending uploads', error)
		}
		console.log(
			`${flags.dryRun ? '[dry-run] would delete' : '[retention-purge] deleted'} pending uploads: ${summary.pendingUploadsDeleted}`
		)
		if (!flags.dryRun) {
			// Se o app caiu entre copiar e publicar, há um objeto final sem dono: o passo dos órfãos o apaga.
			await prisma.file.updateMany({
				where: { status: 'pending', createdAt: { lt: pendingCutoff } },
				data: { status: 'orphan' },
			})
		}

		const orphans = await prisma.file.findMany({
			where: {
				status: 'orphan',
				updatedAt: { lt: orphanCutoff },
			},
			select: { id: true, key: true, thumbnailKey: true, updatedAt: true },
			orderBy: { updatedAt: 'asc' },
		})
		summary.orphansFound = orphans.length
		console.log(`[retention-purge] orphans: ${orphans.length} with updatedAt < ${orphanCutoff.toISOString()} (7d)`)

		for (const file of orphans) {
			if (flags.dryRun) {
				console.log(`[dry-run] would DeleteObject key=${file.key} id=${file.id}`)
				continue
			}
			try {
				await deleteFileObjects(client, bucket, file)
				summary.orphansDeleted += 1
				console.log(`DeletedObject key=${file.key} id=${file.id}`)
			} catch (error) {
				summary.orphansFailed += 1
				console.error(`Failed DeleteObject key=${file.key} id=${file.id}`, error)
			}
		}

		if (flags.dryRun) {
			const expiredEvents = await prisma.sessionEvent.count({
				where: { exp: { lt: now } },
			})
			const expiredSessions = await prisma.activeSession.count({
				where: { exp: { lt: now } },
			})
			summary.sessionEventsDeleted = expiredEvents
			summary.activeSessionsDeleted = expiredSessions
			console.log(
				`[dry-run] would delete SessionEvent exp<now: ${expiredEvents}; ActiveSession exp<now: ${expiredSessions}`
			)
		} else {
			const events = await prisma.sessionEvent.deleteMany({
				where: { exp: { lt: now } },
			})
			const sessions = await prisma.activeSession.deleteMany({
				where: { exp: { lt: now } },
			})
			summary.sessionEventsDeleted = events.count
			summary.activeSessionsDeleted = sessions.count
			console.log(`[retention-purge] deleted SessionEvent=${events.count} ActiveSession=${sessions.count}`)
		}

		const quarantinedUsers = await prisma.user.findMany({
			where: { deletedAt: { not: null, lt: accountCutoff } },
			select: { id: true, deletedAt: true },
			orderBy: { deletedAt: 'asc' },
		})
		summary.quarantinedAccountsFound = quarantinedUsers.length
		console.log(
			`[retention-purge] quarantined accounts: ${quarantinedUsers.length} with deletedAt < ${accountCutoff.toISOString()} (30d)`
		)

		for (const user of quarantinedUsers) {
			if (flags.dryRun) {
				console.log(`[dry-run] would hard-purge user=${user.id} deletedAt=${user.deletedAt?.toISOString()}`)
				continue
			}

			try {
				const files = await prisma.file.findMany({
					where: { ownerId: user.id },
					select: { id: true, key: true, thumbnailKey: true, status: true },
				})
				for (const file of files) {
					try {
						await deleteFileObjects(client, bucket, file)
					} catch (error) {
						console.error(`Failed DeleteObject for purge user=${user.id} file=${file.id}`, error)
					}
					if (file.status !== 'orphan') {
						await prisma.file.update({
							where: { id: file.id },
							data: { status: 'orphan', updatedAt: now },
						})
					}
				}

				const sentinel = createHash('sha256').update(randomBytes(32)).digest('hex')
				await prisma.user.update({
					where: { id: user.id },
					data: {
						email: `deleted_${user.id}@invalid.local`,
						nickname: `deleted_${user.id}`,
						twoFactorEnabledAt: null,
						twoFactorSecretEnc: null,
						twoFactorPendingSecretEnc: null,
						twoFactorLastStep: null,
						name: null,
						photoUrl: null,
						photoThumbnailUrl: null,
						passwordHash: sentinel,
						googleLinkedAt: null,
						googleSub: null,
						googleUnlinkedAt: null,
						settings: [],
						dateOfBirth: null,
						ageVerifiedAt: null,
						lastLoginDevice: null,
						sessionsRevokedAt: now,
					},
				})
				await prisma.activeSession.deleteMany({ where: { userId: user.id } })
				await prisma.aiLog.deleteMany({ where: { userId: user.id } })
				await prisma.notification.deleteMany({ where: { userId: user.id } })
				await prisma.pushSubscription.deleteMany({ where: { userId: user.id } })
				await prisma.twoFactorRecoveryCode.deleteMany({ where: { userId: user.id } })
				await prisma.contentReport.deleteMany({ where: { reporterId: user.id } })
				await deleteModerationCases(prisma, { ownerId: user.id })
				// A trilha de auditoria fica (segurança), mas sem o IP do titular.
				await prisma.auditEvent.updateMany({
					where: { OR: [{ actorId: user.id }, { targetUserId: user.id }] },
					data: { ip: null },
				})

				summary.quarantinedAccountsPurged += 1
				console.log(`Hard-purged quarantined user=${user.id}`)
			} catch (error) {
				summary.quarantinedAccountsFailed += 1
				console.error(`Failed hard-purge user=${user.id}`, error)
			}
		}

		const aiLogRetentionDays = resolveAiLogRetentionDays()
		const aiLogCutoff = new Date(Date.now() - aiLogRetentionDays * DAY_MS)
		if (flags.dryRun) {
			summary.aiLogsDeleted = await prisma.aiLog.count({ where: { createdAt: { lt: aiLogCutoff } } })
			console.log(
				`[dry-run] would delete AiLog createdAt<${aiLogCutoff.toISOString()} (${aiLogRetentionDays}d): ${summary.aiLogsDeleted}`
			)
		} else {
			const aiLogs = await prisma.aiLog.deleteMany({ where: { createdAt: { lt: aiLogCutoff } } })
			summary.aiLogsDeleted = aiLogs.count
			console.log(`[retention-purge] deleted AiLog=${aiLogs.count} (older than ${aiLogRetentionDays}d)`)
		}

		const notificationRetentionDays = resolveNotificationRetentionDays()
		const notificationCutoff = new Date(Date.now() - notificationRetentionDays * DAY_MS)
		if (flags.dryRun) {
			summary.notificationsDeleted = await prisma.notification.count({
				where: { createdAt: { lt: notificationCutoff } },
			})
			console.log(
				`[dry-run] would delete Notification createdAt<${notificationCutoff.toISOString()} (${notificationRetentionDays}d): ${summary.notificationsDeleted}`
			)
		} else {
			const notifications = await prisma.notification.deleteMany({
				where: { createdAt: { lt: notificationCutoff } },
			})
			summary.notificationsDeleted = notifications.count
			console.log(
				`[retention-purge] deleted Notification=${notifications.count} (older than ${notificationRetentionDays}d)`
			)
		}

		const auditRetentionDays = resolveAuditLogRetentionDays()
		const auditCutoff = new Date(Date.now() - auditRetentionDays * DAY_MS)
		if (flags.dryRun) {
			summary.auditEventsDeleted = await prisma.auditEvent.count({ where: { createdAt: { lt: auditCutoff } } })
			console.log(
				`[dry-run] would delete AuditEvent createdAt<${auditCutoff.toISOString()} (${auditRetentionDays}d): ${summary.auditEventsDeleted}`
			)
		} else {
			const auditEvents = await prisma.auditEvent.deleteMany({ where: { createdAt: { lt: auditCutoff } } })
			summary.auditEventsDeleted = auditEvents.count
			console.log(`[retention-purge] deleted AuditEvent=${auditEvents.count} (older than ${auditRetentionDays}d)`)
		}

		summary.moderationCasesDeleted = await purgeDismissedCases(prisma, auditCutoff, flags.dryRun)
		console.log(
			`${flags.dryRun ? '[dry-run] would delete' : '[retention-purge] deleted'} dismissed ModerationCase: ${summary.moderationCasesDeleted} (older than ${auditRetentionDays}d)`
		)

		const jobFilters = [
			{ status: 'succeeded', cutoff: new Date(Date.now() - resolveJobsSucceededRetentionDays() * DAY_MS) },
			{ status: 'failed', cutoff: new Date(Date.now() - resolveJobsFailedRetentionDays() * DAY_MS) },
		]
		for (const { status, cutoff } of jobFilters) {
			const where = { status, finishedAt: { lt: cutoff } }
			if (flags.dryRun) {
				const count = await prisma.job.count({ where })
				summary.jobsDeleted += count
				console.log(`[dry-run] would delete Job status=${status} finishedAt<${cutoff.toISOString()}: ${count}`)
			} else {
				const jobs = await prisma.job.deleteMany({ where })
				summary.jobsDeleted += jobs.count
				console.log(`[retention-purge] deleted Job status=${status}=${jobs.count}`)
			}
		}

		console.log('[retention-purge] summary', JSON.stringify(summary))
		return summary
	} finally {
		await prisma.$disconnect()
	}
}

const isDirectRun = typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href

if (isDirectRun) {
	runRetentionPurge(parseCronArgs())
		.then(() => process.exit(0))
		.catch((error) => {
			console.error(error)
			process.exit(1)
		})
}
