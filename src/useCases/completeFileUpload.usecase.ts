import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'
import { NotFoundError } from '@/errors'
import FileManager from '@/services/Storage/File.manager'
import { getStorageUrlService } from '@/services/Storage/StorageUrl.service'
import { getRootPrismaClient } from '@/utils/workUnitPhases'

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i

type Input = {
	userId: string
	fileId: string
}

export type UploadedFile = {
	id: string
	/** Assinada, com validade curta. Guarde o `id`, não a URL. */
	url: string
	mimeType: string
	sizeBytes: number
}

export default class CompleteFileUpload extends UseCaseMasterPort<Input, UploadedFile> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!OBJECT_ID_PATTERN.test(input.fileId)) {
			throw new NotFoundError('Upload not found')
		}
	}

	async execute({ userId, fileId }: Input): Promise<UploadedFile> {
		const file = await FileManager.create(getRootPrismaClient()).completeDirectUpload({ ownerId: userId, fileId })
		return {
			id: file.id,
			url: await getStorageUrlService().presignPrivateUrl(file.url, file.id),
			mimeType: file.mimeType,
			sizeBytes: file.sizeBytes,
		}
	}
}
