import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import StorageService from '@/services/Storage/Storage.service'
import { startFakeServices } from '../../scripts/lib/fakeServices.cjs'
import { resetExternalBreakersForTests } from '@/services/resilience/externalBreakers'

describe('StorageService com o armazenamento sem resposta', () => {
	let silent: Server
	let requests = 0

	beforeAll(async () => {
		silent = createServer(() => {
			requests += 1
		})
		await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve))
	})

	afterAll(() => {
		resetExternalBreakersForTests()
		silent.closeAllConnections()
		silent.close()
	})

	it('desiste depois de 3 tentativas, em vez de esperar para sempre', async () => {
		const { port } = silent.address() as AddressInfo
		const config = {
			spacesEndpoint: `http://127.0.0.1:${port}`,
			spacesBucket: 'imagens',
			spacesAccessKeyId: 'chave',
			spacesSecretAccessKey: 'segredo',
			spacesPublicBaseUrl: `http://127.0.0.1:${port}/imagens`,
			environment: 'dev',
		}
		const storage = new StorageService(config, 50)

		await expect(storage.deleteObject('a.webp')).rejects.toMatchObject({ name: 'ServiceError' })
		expect(requests).toBe(3)
	})
})

describe('StorageService: envio direto', () => {
	let fakes: Awaited<ReturnType<typeof startFakeServices>>
	let storage: StorageService

	beforeAll(async () => {
		fakes = await startFakeServices()
		storage = new StorageService({
			spacesEndpoint: fakes.origin,
			spacesBucket: 'app',
			spacesAccessKeyId: 'chave',
			spacesSecretAccessKey: 'segredo',
			spacesPublicBaseUrl: `${fakes.origin}/app`,
			environment: 'dev',
		})
	})

	afterAll(async () => {
		resetExternalBreakersForTests()
		await fakes.close()
	})

	it('a URL assina tipo e tamanho e não leva checksum de corpo vazio', async () => {
		const url = new URL(
			await storage.getPresignedPutUrl({
				key: 'pending/a.pdf',
				contentType: 'application/pdf',
				sizeBytes: 9,
				ttlSeconds: 60,
			})
		)

		expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-length;content-type;host')
		expect([...url.searchParams.keys()].filter((name) => name.includes('checksum'))).toEqual([])
	})

	it('lê só o começo e copia enquanto o objeto for o mesmo', async () => {
		await storage.upload({ key: 'pending/a.pdf', buffer: Buffer.from('%PDF-1234'), contentType: 'application/pdf' })
		const object = await storage.readObjectStart('pending/a.pdf', 5)
		expect(object).toMatchObject({ sizeBytes: 9, start: Buffer.from('%PDF-') })

		const copy = { fromKey: 'pending/a.pdf', toKey: 'a.pdf', etag: object!.etag, contentType: 'application/pdf' }
		await expect(storage.copyIfUnchanged(copy)).resolves.toBe(true)
		await storage.upload({ key: 'pending/a.pdf', buffer: Buffer.from('outro'), contentType: 'application/pdf' })
		await expect(storage.copyIfUnchanged(copy)).resolves.toBe(false)
		await expect(storage.readObjectStart('a.pdf', 9)).resolves.toMatchObject({ start: Buffer.from('%PDF-1234') })
	})

	it('objeto que não existe é resposta normal e não abre o circuit breaker', async () => {
		for (let attempt = 0; attempt < 20; attempt++) {
			await expect(storage.readObjectStart('nada', 5)).resolves.toBeNull()
		}
		await expect(storage.deleteObject('nada')).resolves.toBeUndefined()
	})
})
