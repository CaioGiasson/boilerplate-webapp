import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import StorageService from '@/services/Storage/Storage.service'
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
		}
		const storage = new StorageService(config, 50)

		await expect(storage.deleteObject('a.webp')).rejects.toMatchObject({ name: 'ServiceError' })
		expect(requests).toBe(3)
	})
})
