import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'
import { NotFoundError } from '@/errors'
import FileManager from '@/services/Storage/File.manager'
import { getRootPrismaClient } from '@/utils/workUnitPhases'

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i

type Input = {
	userId: string
	fileId: string
}

/** Desiste de um envio não publicado e devolve a reserva à cota. Arquivo publicado fica como está. */
export default class DiscardFileUpload extends UseCaseMasterPort<Input, void> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!OBJECT_ID_PATTERN.test(input.fileId)) {
			throw new NotFoundError('Upload not found')
		}
	}

	async execute({ userId, fileId }: Input): Promise<void> {
		await FileManager.create(getRootPrismaClient()).discardDirectUpload({ ownerId: userId, fileId })
	}
}
