/**
 * Dados fictícios do `npm run demo`. Para mostrar uma tela nova com conteúdo, acrescente os registros aqui.
 */
import { createHash, randomUUID } from 'node:crypto'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { hash } from 'argon2'
import sharp from 'sharp'
import legal from './legalVersions.cjs'
import { createS3Client, defaultStoragePublicBaseUrl } from './s3Client.mjs'

const { LEGAL_VERSIONS } = legal

export const DEMO_PASSWORD = 'Demo#12345'
export const DEMO_ACCOUNTS = {
	user: { name: 'Marina Souza', nickname: 'marina', email: 'marina@example.test', role: 'USER', hue: 200 },
	admin: { name: 'Rafael Lima', nickname: 'rafael', email: 'rafael@example.test', role: 'ADMIN', hue: 270 },
}
/** Só aparecem na lista do admin. Uma sem foto e uma sem e-mail confirmado, para as telas mostrarem os dois casos. */
const OTHER_ACCOUNTS = [
	{ name: 'Beatriz Alves', nickname: 'beatriz', email: 'beatriz@example.test', role: 'USER', hue: 20 },
	{ name: 'Tiago Nunes', nickname: 'tiago', email: 'tiago@example.test', role: 'USER' },
	{
		name: 'Helena Prado',
		nickname: 'helena',
		email: 'helena@example.test',
		role: 'USER',
		hue: 330,
		unverified: true,
	},
]

const HOUR_MS = 60 * 60 * 1000
const ago = (hours) => new Date(Date.now() - hours * HOUR_MS)

function portrait(hue) {
	return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="512" height="512">
<rect width="100" height="100" fill="hsl(${hue} 60% 78%)"/><circle cx="50" cy="40" r="18" fill="hsl(${hue} 45% 35%)"/>
<path d="M14 100a36 32 0 0 1 72 0z" fill="hsl(${hue} 45% 35%)"/></svg>`)
}

/** Grava a foto como o app gravaria: o arquivo, a miniatura e o registro `File`. */
async function addPhoto(prisma, s3, env, user, hue) {
	const key = `${user.id}/avatar/demo.webp`
	const thumbnailKey = `${user.id}/avatar/demo_thumb.webp`
	const photo = await sharp(portrait(hue)).webp().toBuffer()
	const thumbnail = await sharp(photo).resize(200).webp().toBuffer()
	for (const [Key, Body] of [
		[key, photo],
		[thumbnailKey, thumbnail],
	]) {
		await s3.send(new PutObjectCommand({ Bucket: env.SPACES_BUCKET, Key, Body, ContentType: 'image/webp' }))
	}

	const base = defaultStoragePublicBaseUrl(env.SPACES_BUCKET, env.SPACES_ENDPOINT)
	const urls = { url: `${base}/${key}`, thumbnailUrl: `${base}/${thumbnailKey}` }
	await prisma.file.create({
		data: {
			...urls,
			key,
			thumbnailKey,
			category: 'avatar',
			mimeType: 'image/webp',
			sizeBytes: photo.length + thumbnail.length,
			status: 'published',
			ownerId: user.id,
		},
	})
	await prisma.user.update({
		where: { id: user.id },
		data: { photoUrl: urls.url, photoThumbnailUrl: urls.thumbnailUrl },
	})
}

/** Compra paga na Stripe simulada, para o reembolso e a contestação funcionarem também nos exemplos. */
async function addPurchase(prisma, env, user, { productKey, units, amountCents, hours, action }) {
	const purchase = await prisma.purchase.create({
		data: {
			userId: user.id,
			productKey,
			units,
			amountCents,
			currency: 'brl',
			status: action === 'pix' ? 'awaiting_payment' : 'paid',
			unitsDelivered: action === 'pix' ? 0 : units,
			checkoutSessionId: randomUUID(),
			createdAt: ago(hours),
			paidAt: action === 'pix' ? null : ago(hours),
		},
	})
	const response = await fetch(`${env.STRIPE_FAKE_URL}/v1/checkout/sessions`, {
		method: 'POST',
		body: new URLSearchParams({
			'metadata[purchaseId]': purchase.id,
			'payment_intent_data[metadata][purchaseId]': purchase.id,
			'line_items[0][price_data][unit_amount]': amountCents,
			'line_items[0][price_data][currency]': 'brl',
			'line_items[0][price_data][product_data][name]': productKey,
			success_url: `${env.APP_BASE_URL}/pt/store?purchase=${purchase.id}`,
			cancel_url: `${env.APP_BASE_URL}/pt/store`,
			expires_at: Math.floor(Date.now() / 1000) + 3600,
		}),
	})
	const session = await response.json()
	await fetch(session.url, {
		method: 'POST',
		body: new URLSearchParams({ action, webhook: 'off' }),
		redirect: 'manual',
	})
	await prisma.purchase.update({ where: { id: purchase.id }, data: { checkoutSessionId: session.id } })
}

/** Plano Plus em dia, no banco e na Stripe simulada. Os valores são os de `src/constants/plans.ts`. */
async function addSubscription(prisma, env, user) {
	const post = async (path, form) =>
		(await fetch(`${env.STRIPE_FAKE_URL}/v1/${path}`, { method: 'POST', body: new URLSearchParams(form) })).json()

	const customer = await post('customers', { email: user.email })
	const product = await post('products', { id: 'app_plan_plus', name: 'Plus' })
	const price = await post('prices', {
		product: product.id,
		currency: 'brl',
		unit_amount: 1490,
		'recurring[interval]': 'month',
		lookup_key: 'app_plan_plus_month_1490_brl',
	})
	const session = await post('checkout/sessions', {
		mode: 'subscription',
		customer: customer.id,
		'line_items[0][price]': price.id,
		success_url: `${env.APP_BASE_URL}/pt/store?subscription=started`,
		cancel_url: `${env.APP_BASE_URL}/pt/store`,
		expires_at: Math.floor(Date.now() / 1000) + 3600,
	})
	await fetch(session.url, {
		method: 'POST',
		body: new URLSearchParams({ action: 'subscribe', webhook: 'off' }),
		redirect: 'manual',
	})
	await prisma.subscription.create({
		data: {
			userId: user.id,
			customerId: customer.id,
			planKey: 'plus',
			interval: 'month',
			status: 'active',
			currentPeriodEnd: ago(-24 * 30),
		},
	})
}

/** @param {Record<string, string>} env ambiente de `buildDemoEnv` */
export async function seedDemo(env) {
	// Num clone novo o Prisma Client só existe depois do `prisma generate` que a própria demo roda.
	const { PrismaClient } = await import('@prisma/client')
	const prisma = new PrismaClient({ datasourceUrl: env.DATABASE_URL })
	const s3 = createS3Client({
		endpoint: env.SPACES_ENDPOINT,
		accessKeyId: env.SPACES_ACCESS_KEY_ID,
		secretAccessKey: env.SPACES_SECRET_ACCESS_KEY,
	})

	try {
		const passwordHash = await hash(DEMO_PASSWORD)
		const users = {}
		for (const account of [DEMO_ACCOUNTS.user, DEMO_ACCOUNTS.admin, ...OTHER_ACCOUNTS]) {
			const { hue, unverified, ...data } = account
			const createdAt = ago(24 * 30)
			const user = await prisma.user.create({
				data: {
					...data,
					passwordHash,
					createdAt,
					acceptedTermsAt: createdAt,
					acceptedPrivacyAt: createdAt,
					termsVersion: LEGAL_VERSIONS.terms,
					privacyVersion: LEGAL_VERSIONS.privacy,
					dateOfBirth: new Date('1992-04-10T00:00:00.000Z'),
					ageVerifiedAt: createdAt,
					emailVerifiedAt: unverified ? null : createdAt,
				},
			})
			users[account.nickname] = user
			if (hue !== undefined) await addPhoto(prisma, s3, env, user, hue)
		}

		const { marina, rafael, beatriz, tiago, helena } = users
		await prisma.activeSession.createMany({
			data: [
				[3, 'Safari · iPhone'],
				[50, 'Chrome · Windows'],
			].map(([hours, deviceName]) => ({
				userId: marina.id,
				jtiHash: createHash('sha256').update(randomUUID()).digest('hex'),
				device: randomUUID(),
				deviceName,
				createdAt: ago(hours),
				exp: ago(-24 * 5),
			})),
		})
		await prisma.notification.createMany({
			data: [
				{
					title: 'Boas-vindas!',
					text: 'Sua conta está pronta. Complete o perfil.',
					link: '/profile',
					hours: 72,
					read: true,
				},
				{
					title: 'Senha alterada',
					text: 'A senha da sua conta foi trocada ontem.',
					link: '/profile',
					hours: 26,
				},
				{
					title: 'Novidades',
					text: 'Agora você pode ativar a verificação em duas etapas.',
					link: '/config',
					hours: 2,
				},
			].flatMap(({ hours, read, ...notification }) =>
				[marina, rafael].map((user) => ({
					...notification,
					type: 'SYSTEM',
					userId: user.id,
					createdAt: ago(hours),
					readAt: read ? ago(hours - 1) : null,
				}))
			),
		})
		await prisma.auditEvent.createMany({
			data: [
				{
					action: 'operator.role_changed',
					actorType: 'operator',
					targetUserId: rafael.id,
					metadata: { from: 'USER', to: 'ADMIN' },
					createdAt: ago(200),
				},
				{
					action: 'user.password_changed',
					actorType: 'user',
					actorId: marina.id,
					targetUserId: marina.id,
					ip: '203.0.113.10',
					createdAt: ago(26),
				},
				{
					action: 'user.two_factor_enabled',
					actorType: 'user',
					actorId: beatriz.id,
					targetUserId: beatriz.id,
					ip: '203.0.113.24',
					createdAt: ago(5),
				},
			],
		})
		const reported = await prisma.moderationCase.create({
			data: {
				contentType: 'account',
				contentId: tiago.id,
				ownerId: tiago.id,
				status: 'open',
				reportCount: 2,
				createdAt: ago(20),
			},
		})
		await prisma.contentReport.createMany({
			data: [
				[marina, 'spam', 'Mandou o mesmo link de promoção várias vezes.', 20],
				[beatriz, 'harassment', null, 6],
			].map(([reporter, reason, details, hours]) => ({
				caseId: reported.id,
				reporterId: reporter.id,
				reason,
				details,
				createdAt: ago(hours),
			})),
		})
		await prisma.moderationCase.create({
			data: {
				contentType: 'account',
				contentId: helena.id,
				ownerId: helena.id,
				status: 'appealed',
				decisions: [
					{
						decision: 'remove',
						reason: 'Conta usada para divulgar golpe.',
						adminId: rafael.id,
						createdAt: ago(48),
					},
				],
				appealText: 'Minha conta foi invadida. Já troquei a senha e apaguei as mensagens.',
				appealedAt: ago(30),
				createdAt: ago(48),
			},
		})
		await prisma.user.update({ where: { id: helena.id }, data: { bannedAt: ago(48) } })
		await addSubscription(prisma, env, beatriz)
		const storage = { productKey: 'storage_10gb', units: 10 * 1024, amountCents: 1990 }
		await addPurchase(prisma, env, marina, { ...storage, hours: 24 * 12, action: 'card' })
		await addPurchase(prisma, env, beatriz, { ...storage, hours: 30, action: 'card' })
		await addPurchase(prisma, env, marina, {
			productKey: 'storage_50gb',
			units: 50 * 1024,
			amountCents: 6990,
			hours: 0,
			action: 'pix',
		})
		await prisma.user.updateMany({
			where: { id: { in: [marina.id, beatriz.id] } },
			data: { extraStorageMb: storage.units },
		})
		await prisma.featureFlag.createMany({
			data: ['ai_enabled', 'moderation_enabled'].map((key) => ({ key, value: true })),
		})
	} finally {
		await prisma.$disconnect()
		s3.destroy()
	}
}
