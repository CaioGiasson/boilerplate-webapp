import { UPLOADS_PER_USER } from '@/constants/uploadLimits'
import { TooManyRequestsError } from '@/errors'

/**
 * Teto do processo inteiro. Enviar e decodificar uma imagem segura o arquivo na memória: até ~160 MB para uma de 40
 * milhões de pixels. Numa máquina com mais memória, pode subir.
 */
export const UPLOADS_PER_PROCESS = 4
const RETRY_AFTER_SECONDS = 5

/** Quantos uploads rodam ao mesmo tempo; o excedente recebe 429 na hora, sem fila. */
export class UploadSlots {
	private readonly byUser = new Map<string, number>()
	private total = 0

	constructor(
		private readonly perUser: number,
		private readonly perProcess: number
	) {}

	async run<T>(userId: string, upload: () => Promise<T>): Promise<T> {
		const ofUser = this.byUser.get(userId) ?? 0
		if (ofUser >= this.perUser || this.total >= this.perProcess) {
			throw new TooManyRequestsError('Too many uploads in progress. Try again in a moment.', RETRY_AFTER_SECONDS)
		}

		this.byUser.set(userId, ofUser + 1)
		this.total += 1
		try {
			return await upload()
		} finally {
			this.total -= 1
			const left = this.byUser.get(userId)! - 1
			if (left > 0) this.byUser.set(userId, left)
			else this.byUser.delete(userId)
		}
	}
}

const uploadSlots = new UploadSlots(UPLOADS_PER_USER, UPLOADS_PER_PROCESS)

/** Toda rota que recebe arquivo roda aqui dentro, **antes** de ler o corpo e depois de autenticar. */
export function withUploadSlot<T>(userId: string, upload: () => Promise<T>): Promise<T> {
	return uploadSlots.run(userId, upload)
}
