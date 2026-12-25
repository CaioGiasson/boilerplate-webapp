import type { LookupAddress } from 'node:dns'
import { lookup as dnsLookup } from 'node:dns/promises'
import type { LookupFunction } from 'node:net'
import { Agent, fetch, type Response } from 'undici'
import { ValidationError } from '@/errors'
import LogManager from '@/managers/Log.manager'
import { PROFILE_PHOTO_MAX_BYTES } from '@/useCases/uploadUserPhoto.usecase'
import { isBlockedHostname, isBlockedIp, parsePublicHttpUrl, sniffImageMime } from '@/utils/safeImageUrl'

const MAX_REDIRECTS = 3
const FETCH_TIMEOUT_MS = 10_000
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

type LookupFn = (hostname: string) => Promise<LookupAddress[]>

export type RemoteFetchResult = {
	buffer: Buffer
	mimeType: string
}

export type RemoteFetchOptions = {
	lookup?: LookupFn
	isBlockedAddress?: (ip: string) => boolean
	/** Prazo do download inteiro: DNS, redirecionamentos e corpo. */
	timeoutMs?: number
}

/** SSRF-safe fetch for remote avatar/profile images. */
export default class RemoteFetchService {
	private readonly lookup: LookupFn
	private readonly isBlockedAddress: (ip: string) => boolean
	private readonly timeoutMs: number
	private readonly dispatcher: Agent

	constructor(options: RemoteFetchOptions = {}) {
		this.lookup = options.lookup ?? ((hostname) => dnsLookup(hostname, { all: true }))
		this.isBlockedAddress = options.isBlockedAddress ?? isBlockedIp
		this.timeoutMs = options.timeoutMs ?? FETCH_TIMEOUT_MS
		this.dispatcher = new Agent({
			connect: { lookup: (hostname, options, callback) => this.lookupForConnect(hostname, options, callback) },
		})
	}

	async fetchImage(urlString: string): Promise<RemoteFetchResult> {
		try {
			const signal = AbortSignal.timeout(this.timeoutMs)
			const response = await this.fetchFollowing(parsePublicHttpUrl(urlString), MAX_REDIRECTS, signal)
			const buffer = await readLimitedBody(response, PROFILE_PHOTO_MAX_BYTES)
			const mimeType = sniffImageMime(buffer)
			if (!mimeType) {
				throw new ValidationError('URL is not a valid image')
			}
			return { buffer, mimeType }
		} catch (error: unknown) {
			if (error instanceof ValidationError) throw error
			LogManager.error('Remote image download failed', error)
			throw new ValidationError('Could not download image')
		}
	}

	/**
	 * O endereço conferido em `assertPublicHost` pode mudar até a conexão (DNS rebinding), então a conferência se
	 * repete aqui, no endereço que o socket vai usar. Do Node 20 em diante o socket pede a lista (`all: true`) para
	 * testar IPv6 e IPv4; responder com um endereço só dá ERR_INVALID_IP_ADDRESS.
	 */
	private lookupForConnect(...[hostname, options, callback]: Parameters<LookupFunction>): void {
		this.lookup(hostname).then(
			(addresses) => {
				const allowed = addresses.filter((item) => !this.isBlockedAddress(item.address))
				if (allowed.length === 0) {
					callback(new Error('blocked address'), '')
				} else if (options.all) {
					callback(null, allowed)
				} else {
					callback(null, allowed[0].address, allowed[0].family)
				}
			},
			(error: Error) => callback(error, '')
		)
	}

	private async fetchFollowing(url: URL, redirectsLeft: number, signal: AbortSignal): Promise<Response> {
		await this.assertPublicHost(url.hostname, signal)

		const response = await fetch(url, {
			method: 'GET',
			redirect: 'manual',
			signal,
			dispatcher: this.dispatcher,
			headers: {
				Accept: 'image/jpeg,image/png,image/webp,image/gif,*/*;q=0.1',
			},
		})

		if (REDIRECT_STATUSES.has(response.status)) {
			await response.body?.cancel()
			if (redirectsLeft <= 0) {
				throw new ValidationError('Invalid image URL')
			}
			const location = response.headers.get('location')
			if (!location) {
				throw new ValidationError('Invalid image URL')
			}
			const next = parsePublicHttpUrl(new URL(location, url).toString())
			return this.fetchFollowing(next, redirectsLeft - 1, signal)
		}

		if (!response.ok) {
			await response.body?.cancel()
			throw new ValidationError('Could not download image')
		}

		return response
	}

	private async assertPublicHost(hostname: string, signal: AbortSignal): Promise<void> {
		const host = hostname.replace(/^\[|\]$/g, '')
		if (isBlockedHostname(host) || this.isBlockedAddress(host)) {
			throw new ValidationError('Invalid image URL')
		}

		let addresses: LookupAddress[]
		try {
			addresses = await withDeadline(this.lookup(host), signal)
		} catch (error: unknown) {
			LogManager.error('Remote image host lookup failed', error)
			throw new ValidationError('Invalid image URL')
		}

		if (addresses.length === 0 || addresses.some((item) => this.isBlockedAddress(item.address))) {
			throw new ValidationError('Invalid image URL')
		}
	}
}

/** `dns.lookup` não aceita `signal`: sem isto, um DNS que não responde seguraria a requisição além do prazo. */
function withDeadline<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	return new Promise((resolve, reject) => {
		const abort = () => reject(signal.reason)
		promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
		if (signal.aborted) return abort()
		signal.addEventListener('abort', abort, { once: true })
	})
}

async function readLimitedBody(response: Response, maxBytes: number): Promise<Buffer> {
	if (!response.body) {
		throw new ValidationError('URL is not a valid image')
	}

	const reader = response.body.getReader()
	const chunks: Uint8Array[] = []
	let total = 0

	while (true) {
		const { done, value } = await reader.read()
		if (done) break
		total += value.byteLength
		if (total > maxBytes) {
			await reader.cancel()
			throw new ValidationError('Image exceeds size limit')
		}
		chunks.push(value)
	}

	return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
}
