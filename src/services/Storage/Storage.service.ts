import type { GetObjectCommandOutput } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { StorageObjectStart, StoragePort } from '@/services/Storage/storage.port'
import { getStorageConfig, type StorageConfig } from '@/config/env'
import { resolveStorageEndpoint } from '@/config/storageEndpoint.cjs'
import { ServiceError } from '@/errors'
import LogManager from '@/managers/Log.manager'
import { spacesCircuitBreaker } from '@/services/resilience/externalBreakers'
import { isRetryableHttpStatus, retryWithJitter } from '@/utils/retryWithJitter'

export type StorageUploadInput = {
	key: string
	buffer: Buffer
	contentType: string
}

export type StorageUploadResult = {
	key: string
	url: string
}

/** Sem isto o SDK espera para sempre, e o upload não devolve a vaga (`withUploadSlot`). */
const REQUEST_TIMEOUT_MS = 15_000

/**
 * Adapter S3-compatible para DigitalOcean Spaces.
 */
export default class StorageService {
	private client: { send(command: unknown): Promise<unknown> } | null = null
	private s3Module: typeof import('@aws-sdk/client-s3') | null = null
	private config: StorageConfig

	constructor(
		config: StorageConfig = getStorageConfig(),
		private readonly requestTimeoutMs = REQUEST_TIMEOUT_MS
	) {
		this.config = config
	}

	buildPublicUrl(key: string): string {
		return `${this.config.spacesPublicBaseUrl.replace(/\/$/, '')}/${key.replace(/^\//, '')}`
	}

	keyFromCanonicalUrl(canonicalUrl: string): string | null {
		const trimmed = canonicalUrl.trim()
		if (!trimmed) {
			return null
		}

		const base = this.config.spacesPublicBaseUrl.replace(/\/$/, '')
		if (trimmed.startsWith(`${base}/`)) {
			return trimmed.slice(base.length + 1)
		}

		try {
			const parsed = new URL(trimmed)
			const pathname = parsed.pathname.replace(/^\//, '')
			return pathname || null
		} catch {
			return null
		}
	}

	async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
		const { PutObjectCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			await this.runWithResilience('upload', () =>
				client.send(
					new PutObjectCommand({
						Bucket: this.config.spacesBucket,
						Key: input.key,
						Body: input.buffer,
						ContentType: input.contentType,
					})
				)
			)
		} catch (error: unknown) {
			LogManager.error('Storage upload failed', error)
			throw new ServiceError('Failed to upload file to storage', error)
		}

		return {
			key: input.key,
			url: this.buildPublicUrl(input.key),
		}
	}

	async getPresignedGetUrl(key: string, ttlSeconds: number): Promise<string> {
		const { GetObjectCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			return await this.runWithResilience('presign', () =>
				getSignedUrl(
					client as never,
					new GetObjectCommand({
						Bucket: this.config.spacesBucket,
						Key: key,
					}),
					{ expiresIn: ttlSeconds }
				)
			)
		} catch (error: unknown) {
			LogManager.error('Storage presign failed', error)
			throw new ServiceError('Failed to presign storage URL', error)
		}
	}

	async getPresignedPutUrl(input: {
		key: string
		contentType: string
		sizeBytes: number
		ttlSeconds: number
	}): Promise<string> {
		const { PutObjectCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			return await getSignedUrl(
				client as never,
				new PutObjectCommand({
					Bucket: this.config.spacesBucket,
					Key: input.key,
					ContentType: input.contentType,
					ContentLength: input.sizeBytes,
				}),
				// O SDK não assina o tipo por conta própria.
				{ expiresIn: input.ttlSeconds, signableHeaders: new Set(['host', 'content-type', 'content-length']) }
			)
		} catch (error: unknown) {
			LogManager.error('Storage upload presign failed', error)
			throw new ServiceError('Failed to presign storage upload URL', error)
		}
	}

	async readObjectStart(key: string, bytes: number): Promise<StorageObjectStart | null> {
		const { GetObjectCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			return await this.runWithResilience('readStart', () =>
				nullWhenMissingOrChanged(async () => {
					const response = (await client.send(
						new GetObjectCommand({
							Bucket: this.config.spacesBucket,
							Key: key,
							Range: `bytes=0-${bytes - 1}`,
						})
					)) as GetObjectCommandOutput
					const total = response.ContentRange?.split('/')[1]
					if (!total || !response.ETag || !response.Body) throw new Error('Storage ignored the byte range')
					return {
						sizeBytes: Number(total),
						etag: response.ETag,
						start: Buffer.from(await response.Body.transformToByteArray()),
					}
				})
			)
		} catch (error: unknown) {
			LogManager.error('Storage read failed', error)
			throw new ServiceError('Failed to read file from storage', error)
		}
	}

	async copyIfUnchanged(input: {
		fromKey: string
		toKey: string
		etag: string
		contentType: string
	}): Promise<boolean> {
		const { CopyObjectCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			const copied = await this.runWithResilience('copy', () =>
				nullWhenMissingOrChanged(() =>
					client.send(
						new CopyObjectCommand({
							Bucket: this.config.spacesBucket,
							Key: input.toKey,
							CopySource: `${this.config.spacesBucket}/${input.fromKey}`,
							CopySourceIfMatch: input.etag,
							MetadataDirective: 'REPLACE',
							ContentType: input.contentType,
							// Arquivo de usuário é baixado, não aberto como página.
							ContentDisposition: 'attachment',
						})
					)
				)
			)
			return copied !== null
		} catch (error: unknown) {
			LogManager.error('Storage copy failed', error)
			throw new ServiceError('Failed to copy file in storage', error)
		}
	}

	async setObjectAclPrivate(key: string): Promise<void> {
		const { PutObjectAclCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			await this.runWithResilience('setAcl', () =>
				client.send(
					new PutObjectAclCommand({
						Bucket: this.config.spacesBucket,
						Key: key,
						ACL: 'private',
					})
				)
			)
		} catch (error: unknown) {
			LogManager.error('Storage ACL update failed', error)
			throw new ServiceError('Failed to set object ACL to private', error)
		}
	}

	async listObjectKeys(): Promise<string[]> {
		const { ListObjectsV2Command } = await this.getS3Module()
		const client = await this.getClient()
		const keys: string[] = []
		let continuationToken: string | undefined

		do {
			const response = (await client.send(
				new ListObjectsV2Command({
					Bucket: this.config.spacesBucket,
					ContinuationToken: continuationToken,
				})
			)) as { Contents?: { Key?: string }[]; IsTruncated?: boolean; NextContinuationToken?: string }

			for (const item of response.Contents ?? []) {
				if (item.Key) {
					keys.push(item.Key)
				}
			}

			continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined
		} while (continuationToken)

		return keys
	}

	async deleteObject(key: string): Promise<void> {
		const { DeleteObjectCommand } = await this.getS3Module()
		const client = await this.getClient()

		try {
			await this.runWithResilience('delete', () =>
				client.send(
					new DeleteObjectCommand({
						Bucket: this.config.spacesBucket,
						Key: key,
					})
				)
			)
		} catch (error: unknown) {
			LogManager.error('Storage delete failed', error)
			throw new ServiceError('Failed to delete file from storage', error)
		}
	}

	private async runWithResilience<T>(operation: string, fn: () => Promise<T>): Promise<T> {
		return spacesCircuitBreaker.execute(() =>
			retryWithJitter(fn, {
				shouldRetry: (error) => isRetryableSpacesError(error),
				onRetry: (_error, attempt, delayMs) => {
					LogManager.info('Retrying Spaces operation', { operation, attempt, delayMs })
				},
			})
		)
	}

	private async getS3Module() {
		if (!this.s3Module) {
			this.s3Module = await import('@aws-sdk/client-s3')
		}
		return this.s3Module
	}

	private async getClient() {
		if (!this.client) {
			const { S3Client } = await this.getS3Module()
			const endpoint = resolveStorageEndpoint(this.config.spacesEndpoint)
			this.client = new S3Client({
				endpoint: endpoint.url,
				region: 'us-east-1',
				credentials: {
					accessKeyId: this.config.spacesAccessKeyId,
					secretAccessKey: this.config.spacesSecretAccessKey,
				},
				forcePathStyle: endpoint.pathStyle,
				// No padrão do SDK, a URL de envio leva o checksum de um corpo vazio, e o arquivo é recusado.
				requestChecksumCalculation: 'WHEN_REQUIRED',
				// Quem repete é o `retryWithJitter`, em volta de cada chamada.
				maxAttempts: 1,
				requestHandler: {
					connectionTimeout: this.requestTimeoutMs,
					requestTimeout: this.requestTimeoutMs,
					throwOnRequestTimeout: true,
				},
			})
		}
		return this.client
	}
}

/** Falta do objeto é resposta normal: como erro, contaria para o circuit breaker e um usuário o abriria para todos. */
async function nullWhenMissingOrChanged<T>(operation: () => Promise<T>): Promise<T | null> {
	try {
		return await operation()
	} catch (error: unknown) {
		const status = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode
		if (status === 404 || status === 412) return null
		throw error
	}
}

function isRetryableSpacesError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false
	}

	const record = error as { $metadata?: { httpStatusCode?: number }; name?: string }
	const status = record.$metadata?.httpStatusCode
	if (typeof status === 'number') {
		return isRetryableHttpStatus(status)
	}

	// Transient network / throttling errors from AWS SDK
	const name = record.name ?? ''
	return name === 'TimeoutError' || name === 'RequestTimeout' || name === 'NetworkingError'
}

let sharedStorageService: StorageService | undefined

/** Process-wide Spaces adapter (reuses lazy S3 client). Prefer over `new` per upload. */
export function getStorageService(): StoragePort {
	if (!sharedStorageService) {
		sharedStorageService = new StorageService()
	}
	return sharedStorageService
}

/** Test hook — reset or inject a stub between cases. */
export function setStorageServiceForTests(service: StoragePort | undefined): void {
	sharedStorageService = service as StorageService | undefined
}
