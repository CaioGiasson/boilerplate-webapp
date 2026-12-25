import type { StorageUploadInput, StorageUploadResult } from '@/services/Storage/Storage.service'

export type StorageObjectStart = { sizeBytes: number; etag: string; start: Buffer }

/**
 * Spaces/storage port (DI-04). Default adapter: `StorageService` via `getStorageService()`.
 */
export type StoragePort = {
	upload(input: StorageUploadInput): Promise<StorageUploadResult>
	deleteObject(key: string): Promise<void>
	/** URL que aceita só este tipo e exatamente este tamanho. */
	getPresignedPutUrl(input: {
		key: string
		contentType: string
		sizeBytes: number
		ttlSeconds: number
	}): Promise<string>
	/** Tamanho e primeiros bytes, sem baixar o resto. `null` se o objeto não existe. */
	readObjectStart(key: string, bytes: number): Promise<StorageObjectStart | null>
	/** Copia dentro do bucket. `false` se a origem sumiu ou mudou depois do `etag`. */
	copyIfUnchanged(input: { fromKey: string; toKey: string; etag: string; contentType: string }): Promise<boolean>
	getPresignedGetUrl(key: string, ttlSeconds: number): Promise<string>
	buildPublicUrl(key: string): string
	keyFromCanonicalUrl(canonicalUrl: string): string | null
}
