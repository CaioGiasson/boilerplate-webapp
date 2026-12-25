import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'
import { ValidationError } from '@/errors'
import FileManager, { type DirectUpload } from '@/services/Storage/File.manager'
import { getRootPrismaClient } from '@/utils/workUnitPhases'

type Input = {
	userId: string
	mimeType: string
	sizeBytes: number
}

/** Tipo, tamanho e cota são conferidos no `FileManager`. */
export default class RequestFileUpload extends UseCaseMasterPort<Input, DirectUpload> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.userId?.trim()) {
			throw new ValidationError('User id is required')
		}
	}

	async execute({ userId, mimeType, sizeBytes }: Input): Promise<DirectUpload> {
		return FileManager.create(getRootPrismaClient()).requestDirectUpload({ ownerId: userId, mimeType, sizeBytes })
	}
}
