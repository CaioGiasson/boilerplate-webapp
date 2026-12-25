import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ValidationError } from '@/errors'
import RemoteFetchService, { type RemoteFetchOptions } from '@/services/Storage/RemoteFetch.service'
import { PROFILE_PHOTO_MAX_BYTES } from '@/useCases/uploadUserPhoto.usecase'
import { isBlockedIp } from '@/utils/safeImageUrl'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])

/** Servidor HTTP e socket de verdade: um `fetch` falso não passa pelo lookup, onde estava o defeito. */
describe('RemoteFetchService.fetchImage', () => {
	let server: Server
	let port: number
	let paths: string[]
	const routes: Record<string, (response: ServerResponse) => void> = {
		'/a.png': (response) => response.end(PNG),
		'/texto': (response) => response.end('isto não é uma imagem'),
		'/redirect': (response) => redirect(response, '/a.png'),
		'/redirect-ip': (response) => redirect(response, 'http://169.254.169.254/x'),
		'/redirect-host': (response) => redirect(response, `http://interno.example.com:${port}/a.png`),
		'/loop': (response) => redirect(response, '/loop'),
		'/lento-1': (response) => setTimeout(() => redirect(response, '/lento-2'), 120),
		'/lento-2': (response) => setTimeout(() => redirect(response, '/lento-3'), 120),
		'/lento-3': (response) => setTimeout(() => response.end(PNG), 120),
		'/grande': (response) => response.end(Buffer.alloc(PROFILE_PHOTO_MAX_BYTES + 1)),
		'/corpo-parado': (response) => void response.write(PNG),
	}

	function redirect(response: ServerResponse, location: string): void {
		response.writeHead(302, { location }).end()
	}

	beforeAll(async () => {
		server = createServer((request, response) => {
			paths.push(request.url ?? '')
			routes[request.url ?? '']?.(response)
		})
		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
		port = (server.address() as AddressInfo).port
	})

	afterAll(async () => {
		server.closeAllConnections()
		await new Promise((resolve) => server.close(resolve))
	})

	beforeEach(() => {
		paths = []
	})

	const addresses: Record<string, string> = { 'cdn.example.com': '127.0.0.1', 'interno.example.com': '10.0.0.5' }
	const lookup = jest.fn(async (hostname: string) => [{ address: addresses[hostname], family: 4 }])

	/** Só o 127.0.0.1 do servidor de teste é liberado; o resto segue a regra real. */
	function service(options: RemoteFetchOptions = {}) {
		return new RemoteFetchService({
			lookup,
			isBlockedAddress: (ip) => ip !== '127.0.0.1' && isBlockedIp(ip),
			...options,
		})
	}

	const url = (path: string) => `http://cdn.example.com:${port}${path}`

	it.each(['/a.png', '/redirect'])('baixa a imagem de %s', async (path) => {
		await expect(service().fetchImage(url(path))).resolves.toEqual({ buffer: PNG, mimeType: 'image/png' })
	})

	it('recusa o que não é imagem', async () => {
		await expect(service().fetchImage(url('/texto'))).rejects.toThrow('not a valid image')
	})

	it.each(['http://localhost/a.png', 'http://app.localhost/a.png', 'http://printer.local/a.png'])(
		'recusa o nome interno %s sem resolver DNS',
		async (internal) => {
			lookup.mockClear()
			await expect(service().fetchImage(internal)).rejects.toBeInstanceOf(ValidationError)
			expect(lookup).not.toHaveBeenCalled()
		}
	)

	it('com a regra padrão, recusa host que resolve para o loopback', async () => {
		const strict = new RemoteFetchService({ lookup })
		await expect(strict.fetchImage(url('/a.png'))).rejects.toBeInstanceOf(ValidationError)
		expect(paths).toEqual([])
	})

	it('recusa a conexão quando o DNS muda para um IP bloqueado depois da conferência (rebinding)', async () => {
		const rebinding = jest
			.fn()
			.mockResolvedValueOnce([{ address: '93.184.216.34', family: 4 }])
			.mockResolvedValue([{ address: '127.0.0.1', family: 4 }])
		const strict = new RemoteFetchService({ lookup: rebinding })

		await expect(strict.fetchImage(url('/a.png'))).rejects.toBeInstanceOf(ValidationError)
		expect(rebinding).toHaveBeenCalledTimes(2)
		expect(paths).toEqual([])
	})

	it.each(['/redirect-ip', '/redirect-host'])('recusa %s, que leva a endereço privado', async (path) => {
		await expect(service().fetchImage(url(path))).rejects.toThrow('Invalid image URL')
		expect(paths).toEqual([path])
	})

	it('para depois de três redirecionamentos', async () => {
		await expect(service().fetchImage(url('/loop'))).rejects.toBeInstanceOf(ValidationError)
		expect(paths).toHaveLength(4)
	})

	it('o prazo vale para a cadeia inteira, não para cada passo', async () => {
		await expect(service({ timeoutMs: 250 }).fetchImage(url('/lento-1'))).rejects.toBeInstanceOf(ValidationError)
		await expect(service({ timeoutMs: 5_000 }).fetchImage(url('/lento-1'))).resolves.toBeDefined()
	})

	it.each([
		['o corpo para no meio', '/corpo-parado', lookup],
		['o DNS não responde', '/a.png', jest.fn(() => new Promise<never>(() => undefined))],
		[
			'o DNS trava na hora de conectar',
			'/a.png',
			jest.fn(() => new Promise<never>(() => undefined)).mockImplementationOnce(lookup as never),
		],
	])('desiste no prazo quando %s', async (_reason, path, dns) => {
		await expect(service({ timeoutMs: 300, lookup: dns }).fetchImage(url(path))).rejects.toBeInstanceOf(
			ValidationError
		)
		expect(paths).toEqual(path === '/corpo-parado' ? [path] : [])
	})

	it('recusa imagem acima do limite', async () => {
		await expect(service().fetchImage(url('/grande'))).rejects.toThrow('Image exceeds size limit')
	})
})
