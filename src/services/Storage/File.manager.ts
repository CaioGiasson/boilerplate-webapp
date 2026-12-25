import { randomBytes } from 'crypto'
import { ConflictError, ForbiddenError, NotFoundError, ServiceError, ValidationError } from '@/errors'
import { PENDING_UPLOAD_PREFIX } from '@/config/storageEndpoint.cjs'
import {
	DIRECT_UPLOAD_RESERVATION_MS,
	DIRECT_UPLOAD_SIGNATURE_BYTES,
	DIRECT_UPLOAD_TYPES,
	DIRECT_UPLOAD_URL_TTL_SECONDS,
} from '@/constants/directUpload'
import { USER_STORAGE_QUOTA_BYTES } from '@/constants/storageQuota'
import FileRepository from '@/repositories/File.repository'
import UserRepository from '@/repositories/User.repository'
import { SharpImageProcessor, type ImageProcessorPort, type ImageVariant } from '@/services/Storage/imageProcessor'
import { getStorageService } from '@/services/Storage/Storage.service'
import type { StoragePort } from '@/services/Storage/storage.port'
import type { File, Prisma } from '@prisma/client'

const AVATAR_CATEGORY = 'avatars'
const IMAGE_CATEGORY = 'images'
const DIRECT_UPLOAD_CATEGORY = 'files'
const KEY_ALLOCATION_ATTEMPTS = 5
const OUTPUT_EXTENSION = 'webp'
const THUMBNAIL_KEY_SUFFIX = '.thumb.webp'

export type StoredImage = {
	url: string
	thumbnailUrl: string
	fileId: string
}

export type DirectUpload = {
	fileId: string
	uploadUrl: string
	/** O envio precisa ir com estes cabeçalhos: eles fazem parte da assinatura. */
	headers: Record<string, string>
	expiresAt: Date
}

/** Chave do thumbnail derivada da chave principal: nunca colide, pois a principal é única. */
export function thumbnailKeyFor(key: string): string {
	return key.replace(/\.webp$/, THUMBNAIL_KEY_SUFFIX)
}

function randomKey(ownerId: string, category: string, extension: string): string {
	return `${ownerId}/${category}/${randomBytes(16).toString('hex')}.${extension}`
}

/** `Object.hasOwn`: o tipo vem do pedido, e `constructor` também é chave de todo objeto. */
function directUploadType(mimeType: string) {
	return Object.hasOwn(DIRECT_UPLOAD_TYPES, mimeType) ? DIRECT_UPLOAD_TYPES[mimeType] : undefined
}

function reservationCutoff(): Date {
	return new Date(Date.now() - DIRECT_UPLOAD_RESERVATION_MS)
}

function quotaExceeded(): ForbiddenError {
	return new ForbiddenError('Storage quota exceeded', 'STORAGE_QUOTA_EXCEEDED')
}

export default class FileManager {
	constructor(
		private storageService: StoragePort,
		private fileRepository: FileRepository,
		private imageProcessor: ImageProcessorPort = new SharpImageProcessor(),
		private quotaOf: (ownerId: string) => Promise<number> = async () => USER_STORAGE_QUOTA_BYTES
	) {}

	static create(
		prisma: Prisma.TransactionClient,
		storage: StoragePort = getStorageService(),
		imageProcessor?: ImageProcessorPort
	): FileManager {
		return new FileManager(storage, new FileRepository(prisma), imageProcessor, (ownerId) =>
			new UserRepository(prisma).findStorageQuotaBytes(ownerId)
		)
	}

	/**
	 * Normaliza (WebP quadrado), gera thumbnail, faz upload e publica o avatar. Não marca o anterior como orphan —
	 * isso só deve acontecer depois que o User.photoUrl for atualizado com sucesso.
	 */
	async storeAvatar(input: { buffer: Buffer; ownerId: string }): Promise<StoredImage> {
		return this.storeObject({ ...input, category: AVATAR_CATEGORY, variant: 'avatar' })
	}

	/** Upload de imagem de galeria (WebP, até 1600 px) com thumbnail; retorna URLs e id do File. */
	async storeImage(input: { buffer: Buffer; ownerId: string }): Promise<StoredImage> {
		return this.storeObject({ ...input, category: IMAGE_CATEGORY, variant: 'image' })
	}

	private async allocateUniqueKey(ownerId: string, category: string): Promise<string> {
		for (let attempt = 0; attempt < KEY_ALLOCATION_ATTEMPTS; attempt++) {
			const key = randomKey(ownerId, category, OUTPUT_EXTENSION)
			const existing = await this.fileRepository.findByKey(key)
			if (!existing) {
				return key
			}
		}

		throw new ServiceError('Failed to allocate a unique storage key')
	}

	private async storeObject(input: {
		buffer: Buffer
		ownerId: string
		category: string
		variant: ImageVariant
	}): Promise<StoredImage> {
		if (!input.ownerId) {
			throw new ValidationError('ownerId is required')
		}

		const processed = await this.imageProcessor.process(input.buffer, input.variant)
		const sizeBytes = processed.main.byteLength + processed.thumbnail.byteLength

		if ((await this.reservedBytes(input.ownerId)) + sizeBytes > (await this.quotaOf(input.ownerId))) {
			throw quotaExceeded()
		}

		for (let attempt = 0; attempt < KEY_ALLOCATION_ATTEMPTS; attempt++) {
			const key = await this.allocateUniqueKey(input.ownerId, input.category)
			const thumbnailKey = thumbnailKeyFor(key)
			const url = this.storageService.buildPublicUrl(key)
			const thumbnailUrl = this.storageService.buildPublicUrl(thumbnailKey)

			try {
				const pending = await this.fileRepository.createPending({
					key,
					url,
					thumbnailKey,
					thumbnailUrl,
					category: input.category,
					mimeType: processed.mimeType,
					sizeBytes,
					ownerId: input.ownerId,
				})

				try {
					const uploaded = await this.storageService.upload({
						key,
						buffer: processed.main,
						contentType: processed.mimeType,
					})
					try {
						const uploadedThumbnail = await this.storageService.upload({
							key: thumbnailKey,
							buffer: processed.thumbnail,
							contentType: processed.mimeType,
						})
						await this.fileRepository.markPublished(pending.id)
						return { url: uploaded.url, thumbnailUrl: uploadedThumbnail.url, fileId: pending.id }
					} catch (error: unknown) {
						// Sem o thumbnail o par fica incompleto: não deixa o objeto principal órfão no bucket.
						await this.storageService.deleteObject(key).catch(() => undefined)
						throw error
					}
				} catch (error: unknown) {
					await this.fileRepository.markFailed(pending.id)
					throw error
				}
			} catch (error: unknown) {
				if (error instanceof ConflictError && attempt < KEY_ALLOCATION_ATTEMPTS - 1) {
					continue
				}
				throw error
			}
		}

		throw new ServiceError('Failed to allocate a unique storage key')
	}

	/** Reserva a cota e devolve a URL para o navegador enviar o arquivo direto ao bucket. */
	async requestDirectUpload(input: { ownerId: string; mimeType: string; sizeBytes: number }): Promise<DirectUpload> {
		const type = directUploadType(input.mimeType)
		if (!type) {
			throw new ValidationError('Unsupported file type')
		}
		if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 1 || input.sizeBytes > type.maxBytes) {
			throw new ValidationError(`File must be between 1 byte and ${type.maxBytes / 1024 / 1024} MB`)
		}

		const key = randomKey(input.ownerId, DIRECT_UPLOAD_CATEGORY, type.extension)
		const file = await this.fileRepository.createPending({
			key,
			url: this.storageService.buildPublicUrl(key),
			category: DIRECT_UPLOAD_CATEGORY,
			mimeType: input.mimeType,
			sizeBytes: input.sizeBytes,
			ownerId: input.ownerId,
		})

		// Soma depois de criar: de dois pedidos ao mesmo tempo, pelo menos um enxerga o outro.
		if ((await this.reservedBytes(input.ownerId)) > (await this.quotaOf(input.ownerId))) {
			await this.fileRepository.finishPending(file.id, 'failed')
			throw quotaExceeded()
		}

		return {
			fileId: file.id,
			uploadUrl: await this.storageService.getPresignedPutUrl({
				key: PENDING_UPLOAD_PREFIX + key,
				contentType: input.mimeType,
				sizeBytes: input.sizeBytes,
				ttlSeconds: DIRECT_UPLOAD_URL_TTL_SECONDS,
			}),
			headers: { 'Content-Type': input.mimeType },
			expiresAt: new Date(Date.now() + DIRECT_UPLOAD_URL_TTL_SECONDS * 1000),
		}
	}

	/**
	 * Confere o que chegou e publica. A URL de envio continua valendo por alguns minutos, então o arquivo aprovado é
	 * copiado para outra chave: quem reenviar não troca o que já foi conferido.
	 */
	async completeDirectUpload(input: { ownerId: string; fileId: string }): Promise<File> {
		const file = await this.findDirectUpload(input)
		if (file.status !== 'pending') return this.alreadyFinished(file)

		const pendingKey = PENDING_UPLOAD_PREFIX + file.key
		if (file.createdAt <= reservationCutoff()) {
			await this.rejectDirectUpload(file.id, pendingKey)
			throw new ConflictError('Upload expired', 'UPLOAD_EXPIRED')
		}

		const object = await this.storageService.readObjectStart(pendingKey, DIRECT_UPLOAD_SIGNATURE_BYTES)
		if (!object) return this.finishedMeanwhile(file.id)

		if (object.sizeBytes !== file.sizeBytes || !directUploadType(file.mimeType)?.matches(object.start)) {
			await this.rejectDirectUpload(file.id, pendingKey)
			throw new ValidationError('The file does not match the declared type and size', 'UPLOAD_REJECTED')
		}

		const copied = await this.storageService.copyIfUnchanged({
			fromKey: pendingKey,
			toKey: file.key,
			etag: object.etag,
			contentType: file.mimeType,
		})
		if (!copied) return this.finishedMeanwhile(file.id)

		if (!(await this.fileRepository.finishPending(file.id, 'published'))) return this.finishedMeanwhile(file.id)
		// Se falhar, o `retention-purge` apaga.
		await this.storageService.deleteObject(pendingKey).catch(() => undefined)
		return { ...file, status: 'published' }
	}

	/** A pessoa desistiu: libera a reserva da cota. Não mexe no que já foi publicado. */
	async discardDirectUpload(input: { ownerId: string; fileId: string }): Promise<void> {
		const file = await this.findDirectUpload(input)
		if (file.status === 'pending') await this.rejectDirectUpload(file.id, PENDING_UPLOAD_PREFIX + file.key)
	}

	private async findDirectUpload(input: { ownerId: string; fileId: string }): Promise<File> {
		const file = await this.fileRepository.findById(input.fileId)
		if (!file || file.ownerId !== input.ownerId || file.category !== DIRECT_UPLOAD_CATEGORY) {
			throw new NotFoundError('Upload not found')
		}
		return file
	}

	private async rejectDirectUpload(fileId: string, pendingKey: string): Promise<void> {
		await this.storageService.deleteObject(pendingKey)
		// `orphan`, não `failed`: outra confirmação pode ter copiado o arquivo, e só dos órfãos o `retention-purge` cuida.
		await this.fileRepository.finishPending(fileId, 'orphan')
	}

	/** O objeto não está mais lá: ou outra confirmação do mesmo envio terminou antes, ou nada foi enviado. */
	private async finishedMeanwhile(fileId: string): Promise<File> {
		const current = await this.fileRepository.findById(fileId)
		if (current && current.status !== 'pending') return this.alreadyFinished(current)
		throw new ConflictError('The file has not been uploaded yet', 'UPLOAD_NOT_RECEIVED')
	}

	private alreadyFinished(file: File): File {
		if (file.status === 'published') return file
		throw new NotFoundError('Upload not found')
	}

	private reservedBytes(ownerId: string): Promise<number> {
		return this.fileRepository.sumReservedBytesByOwner(ownerId, reservationCutoff())
	}

	async orphanByUrl(url: string): Promise<void> {
		await this.fileRepository.markOrphanByUrl(url)
	}

	async deletePublishedByFileId(fileId: string): Promise<void> {
		const file = await this.fileRepository.findById(fileId)
		if (!file) {
			return
		}
		await this.deleteObjects(file)
		await this.fileRepository.markOrphanByUrl(file.url)
	}

	/**
	 * Apaga no Spaces todos os objetos ainda rastreáveis do dono (published, orphan, pending, failed)
	 * e marca cada File como orphan. Usar cliente Prisma raiz (fora da TX do use case).
	 */
	async deleteAllOwnedObjectsByOwner(ownerId: string): Promise<void> {
		const files = await this.fileRepository.listOwnedForErasure(ownerId)
		for (const file of files) {
			await this.deleteObjects(file)
			await this.fileRepository.markOrphanById(file.id)
		}
	}

	/** Apaga o objeto principal e, quando existir, o thumbnail (arquivos legados não têm). */
	private async deleteObjects(file: { key: string; thumbnailKey?: string | null }): Promise<void> {
		await this.storageService.deleteObject(file.key)
		if (file.thumbnailKey) {
			await this.storageService.deleteObject(file.thumbnailKey)
		}
	}
}
