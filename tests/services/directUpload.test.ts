import { DIRECT_UPLOAD_RESERVATION_MS, DIRECT_UPLOAD_TYPES } from '@/constants/directUpload'
import { USER_STORAGE_QUOTA_BYTES } from '@/constants/storageQuota'
import FileManager from '@/services/Storage/File.manager'

const OWNER_ID = '507f1f77bcf86cd799439011'
const PDF = Buffer.from('%PDF-1.7 conteúdo')

type FakeFile = Record<string, unknown> & { id: string; key: string; status: string; sizeBytes: number }

/** Banco e bucket em memória, para conferir o que sobra depois de cada caminho. */
function createWorld({ published = 0 } = {}) {
	const files: FakeFile[] = []
	const objects = new Map<string, Buffer>()
	const repository = {
		createPending: async (input: Record<string, unknown>) => {
			const file = { ...input, id: `file-${files.length + 1}`, status: 'pending', createdAt: new Date() }
			files.push(file as unknown as FakeFile)
			return file
		},
		findById: async (id: string) => {
			const file = files.find((item) => item.id === id)
			return file ? { ...file } : null
		},
		finishPending: async (id: string, status: string) => {
			const file = files.find((item) => item.id === id && item.status === 'pending')
			if (file) file.status = status
			return Boolean(file)
		},
		sumReservedBytesByOwner: async () =>
			published +
			files.filter((file) => file.status === 'pending').reduce((sum, file) => sum + file.sizeBytes, 0),
	}
	const storage = {
		buildPublicUrl: (key: string) => `https://cdn.example.com/${key}`,
		getPresignedPutUrl: jest.fn(async ({ key }: { key: string }) => `https://bucket.example.com/${key}?assinada`),
		readObjectStart: jest.fn(async (key: string, bytes: number) => {
			const body = objects.get(key)
			return body ? { sizeBytes: body.length, etag: body.toString(), start: body.subarray(0, bytes) } : null
		}),
		copyIfUnchanged: jest.fn(async ({ fromKey, toKey, etag }: Record<string, string>) => {
			const body = objects.get(fromKey)
			if (body?.toString() !== etag) return false
			objects.set(toKey, body)
			return true
		}),
		deleteObject: jest.fn(async (key: string) => void objects.delete(key)),
	}
	const manager = new FileManager(storage as never, repository as never, {} as never)
	return { manager, files, objects, storage }
}

async function requested(world: ReturnType<typeof createWorld>, body = PDF) {
	const upload = await world.manager.requestDirectUpload({
		ownerId: OWNER_ID,
		mimeType: 'application/pdf',
		sizeBytes: body.length,
	})
	const { key } = world.files[0]
	return { fileId: upload.fileId, upload, key, pendingKey: `pending/${key}` }
}

describe('requestDirectUpload', () => {
	it('assina o tipo e o tamanho para uma chave provisória', async () => {
		const world = createWorld()
		const { upload, key, pendingKey } = await requested(world)

		expect(key).toMatch(/^507f1f77bcf86cd799439011\/files\/[a-f0-9]{32}\.pdf$/)
		expect(world.storage.getPresignedPutUrl).toHaveBeenCalledWith({
			key: pendingKey,
			contentType: 'application/pdf',
			sizeBytes: PDF.length,
			ttlSeconds: 900,
		})
		expect(upload.headers).toEqual({ 'Content-Type': 'application/pdf' })
	})

	it.each([
		['image/jpeg', 10],
		['constructor', 10],
		['application/pdf', 0],
		['application/pdf', 1.5],
		['application/pdf', 50 * 1024 * 1024 + 1],
	])('recusa %s com %d bytes sem criar registro', async (mimeType, sizeBytes) => {
		const world = createWorld()
		await expect(
			world.manager.requestDirectUpload({ ownerId: OWNER_ID, mimeType, sizeBytes })
		).rejects.toMatchObject({
			statusCode: 400,
		})
		expect(world.files).toEqual([])
	})

	it('envios em andamento contam na cota, e o recusado não fica reservando espaço', async () => {
		const world = createWorld({ published: USER_STORAGE_QUOTA_BYTES - PDF.length })
		await requested(world)

		await expect(requested(world)).rejects.toMatchObject({ code: 'STORAGE_QUOTA_EXCEEDED', statusCode: 403 })
		expect(world.files.map((file) => file.status)).toEqual(['pending', 'failed'])
	})
})

describe('completeDirectUpload', () => {
	it('publica em outra chave, apaga a provisória e aceita a confirmação repetida', async () => {
		const world = createWorld()
		const { fileId, key, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)

		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).resolves.toMatchObject({
			key,
			status: 'published',
		})
		expect([...world.objects.keys()]).toEqual([key])
		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).resolves.toMatchObject({ key })
	})

	it.each([
		['conteúdo de outro tipo', Buffer.from('<html>'.padEnd(PDF.length))],
		['tamanho diferente', Buffer.concat([PDF, PDF])],
	])('%s: apaga o arquivo e recusa', async (_case, body) => {
		const world = createWorld()
		const { fileId, pendingKey } = await requested(world)
		world.objects.set(pendingKey, body)

		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).rejects.toMatchObject({
			code: 'UPLOAD_REJECTED',
		})
		expect(world.objects.size).toBe(0)
		expect(world.files[0].status).toBe('orphan')
	})

	it('arquivo trocado depois da conferência não é publicado', async () => {
		const world = createWorld()
		const { fileId, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)
		const read = world.storage.readObjectStart.getMockImplementation()!
		world.storage.readObjectStart.mockImplementationOnce(async (key, bytes) => {
			const checked = await read(key, bytes)
			world.objects.set(pendingKey, Buffer.from('trocado'))
			return checked
		})

		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).rejects.toMatchObject({
			code: 'UPLOAD_NOT_RECEIVED',
		})
		expect(world.files[0].status).toBe('pending')
		expect([...world.objects.keys()]).toEqual([pendingKey])
	})

	it('duas confirmações ao mesmo tempo dão certo, e o arquivo continua publicado', async () => {
		const world = createWorld()
		const { fileId, key, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)
		const complete = () => world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })

		await expect(Promise.all([complete(), complete()])).resolves.toHaveLength(2)
		expect(world.files[0].status).toBe('published')
		expect(world.objects.has(key)).toBe(true)
	})

	it('recusa depois de uma cópia já feita deixa o arquivo final para a limpeza de órfãos', async () => {
		const world = createWorld()
		const { fileId, key, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)
		const complete = () => world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })
		const copy = world.storage.copyIfUnchanged.getMockImplementation()!
		world.storage.copyIfUnchanged.mockImplementationOnce(async (input) => {
			const copied = await copy(input)
			world.objects.set(pendingKey, Buffer.from('<html>'.padEnd(PDF.length)))
			await expect(complete()).rejects.toMatchObject({ code: 'UPLOAD_REJECTED' })
			return copied
		})

		await expect(complete()).rejects.toMatchObject({ statusCode: 404 })
		expect([...world.objects.keys()]).toEqual([key])
		expect(world.files[0].status).toBe('orphan')
	})

	it('sem envio, pede para repetir e mantém a reserva', async () => {
		const world = createWorld()
		const { fileId } = await requested(world)

		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).rejects.toMatchObject({
			code: 'UPLOAD_NOT_RECEIVED',
			statusCode: 409,
		})
		expect(world.files[0].status).toBe('pending')
	})

	it('depois do prazo da reserva, apaga e recusa', async () => {
		const world = createWorld()
		const { fileId, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)
		world.files[0].createdAt = new Date(Date.now() - DIRECT_UPLOAD_RESERVATION_MS)

		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).rejects.toMatchObject({
			code: 'UPLOAD_EXPIRED',
		})
		expect(world.objects.size).toBe(0)
		expect(world.files[0].status).toBe('orphan')
	})

	it('não deixa confirmar o envio de outra pessoa nem arquivo que não veio por aqui', async () => {
		const world = createWorld()
		const { fileId, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)

		await expect(world.manager.completeDirectUpload({ ownerId: 'outra', fileId })).rejects.toMatchObject({
			statusCode: 404,
		})
		world.files[0].category = 'avatars'
		await expect(world.manager.completeDirectUpload({ ownerId: OWNER_ID, fileId })).rejects.toMatchObject({
			statusCode: 404,
		})
		expect(world.objects.size).toBe(1)
	})
})

describe('discardDirectUpload', () => {
	it('apaga o que chegou e libera a reserva; publicado fica como está', async () => {
		const world = createWorld()
		const { fileId, key, pendingKey } = await requested(world)
		world.objects.set(pendingKey, PDF)
		await world.manager.discardDirectUpload({ ownerId: OWNER_ID, fileId })
		expect(world.objects.size).toBe(0)
		expect(world.files[0].status).toBe('orphan')

		Object.assign(world.files[0], { status: 'published' })
		world.objects.set(key, PDF)
		await world.manager.discardDirectUpload({ ownerId: OWNER_ID, fileId })
		expect(world.objects.has(key)).toBe(true)
		expect(world.files[0].status).toBe('published')
	})

	it('envio de outra pessoa: 404', async () => {
		const world = createWorld()
		const { fileId } = await requested(world)
		await expect(world.manager.discardDirectUpload({ ownerId: 'outra', fileId })).rejects.toMatchObject({
			statusCode: 404,
		})
		expect(world.files[0].status).toBe('pending')
	})
})

it.each([
	['isom', true],
	['mp42', true],
	['heic', false],
	['avif', false],
	['qt  ', false],
])('MP4 com a marca "%s": %s', (brand, accepted) => {
	const start = Buffer.from(`\0\0\0\x18ftyp${brand}\0\0\0\0`, 'latin1')
	expect(DIRECT_UPLOAD_TYPES['video/mp4'].matches(start)).toBe(accepted)
})
