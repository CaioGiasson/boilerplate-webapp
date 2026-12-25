import { expect, test, type APIRequestContext } from '@playwright/test'
import { USER_STORAGE_QUOTA_BYTES } from '../../src/constants/storageQuota'
import { headersFor, json, newUser, register, type E2eUser } from '../support/api'
import { deleteE2eUsers, disconnectDb, prismaClient } from '../support/db'

const PDF = Buffer.from('%PDF-1.7 teste')
type Authorized = { data: { upload: { fileId: string; uploadUrl: string; headers: Record<string, string> } } }

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

const ask = (request: APIRequestContext, user: E2eUser) =>
	request.post('/api/v1/files/uploads', {
		headers: headersFor(user),
		data: { mimeType: 'application/pdf', sizeBytes: PDF.length },
	})

const complete = (request: APIRequestContext, user: E2eUser, fileId: string) =>
	request.post(`/api/v1/files/uploads/${fileId}/complete`, { headers: headersFor(user) })

async function send(request: APIRequestContext, user: E2eUser, body: Buffer) {
	const { upload } = (await json<Authorized>(await ask(request, user))).data
	const sent = await request.put(upload.uploadUrl, { headers: upload.headers, data: body })
	expect(sent.status()).toBe(200)
	return upload
}

test('arquivo certo é publicado; fora das regras é apagado', async ({ request }) => {
	const user = newUser()
	await register(request, user)

	const good = await send(request, user, PDF)
	const done = await complete(request, user, good.fileId)
	expect(done.status()).toBe(200)
	const { file } = (await json<{ data: { file: { url: string } } }>(done)).data
	expect(await (await request.get(file.url)).body()).toEqual(PDF)
	// A URL de envio ainda vale, mas não alcança o arquivo publicado.
	await request.put(good.uploadUrl, { headers: good.headers, data: Buffer.from('%PDF-trocado!!') })
	expect(await (await request.get(file.url)).body()).toEqual(PDF)

	const bad = await send(request, user, Buffer.from('<script></script>'.slice(0, PDF.length)))
	const refused = await complete(request, user, bad.fileId)
	expect([refused.status(), (await json(refused)).code]).toEqual([400, 'UPLOAD_REJECTED'])
	expect((await request.get(bad.uploadUrl.split('?')[0])).status()).toBe(404)
	expect((await complete(request, user, bad.fileId)).status()).toBe(404)
})

test('cota: pedidos ao mesmo tempo não passam do limite', async ({ request }) => {
	const user = newUser()
	await register(request, user)
	const { id: ownerId } = await prismaClient().user.findFirstOrThrow({ where: { email: user.email } })
	const key = `${ownerId}/files/cheio.pdf`
	await prismaClient().file.create({
		data: {
			key,
			url: key,
			category: 'files',
			mimeType: 'application/pdf',
			ownerId,
			status: 'published',
			sizeBytes: USER_STORAGE_QUOTA_BYTES - PDF.length,
		},
	})

	const statuses = (await Promise.all([1, 2, 3, 4].map(() => ask(request, user)))).map((answer) => answer.status())
	expect(statuses.filter((status) => status === 201).length).toBeLessThanOrEqual(1)
	expect(statuses.filter((status) => status !== 201 && status !== 403)).toEqual([])
})

test('desistir devolve a reserva à cota', async ({ request }) => {
	const user = newUser()
	await register(request, user)
	const { fileId } = await send(request, user, PDF)
	const discard = () => request.delete(`/api/v1/files/uploads/${fileId}`, { headers: headersFor(user) })
	expect([(await discard()).status(), (await discard()).status()]).toEqual([204, 204])
	expect((await complete(request, user, fileId)).status()).toBe(404)
	const file = await prismaClient().file.findUniqueOrThrow({ where: { id: fileId } })
	expect(file.status).toBe('orphan')
})

test('exige sessão, e ninguém confirma o envio de outra pessoa', async ({ request, playwright, baseURL }) => {
	const anonymous = await playwright.request.newContext({ baseURL })
	expect((await ask(anonymous, newUser())).status()).toBe(401)
	await anonymous.dispose()

	const owner = newUser()
	await register(request, owner)
	const { fileId } = await send(request, owner, PDF)
	const other = newUser()
	await register(request, other)
	expect((await complete(request, other, fileId)).status()).toBe(404)
	const stolen = await request.delete(`/api/v1/files/uploads/${fileId}`, { headers: headersFor(other) })
	expect(stolen.status()).toBe(404)
})
