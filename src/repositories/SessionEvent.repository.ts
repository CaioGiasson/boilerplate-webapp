import { Prisma, SessionEventType } from '@prisma/client'
import { RepositoryError } from '@/errors'
import { hashSessionJti } from '@/utils/session'

/** Evento vencido é apagado pelo `retention-purge`: limpar aqui faria logouts de contas diferentes conflitarem. */
export default class SessionEventRepository {
	private prisma: Prisma.TransactionClient

	constructor(prisma: Prisma.TransactionClient) {
		this.prisma = prisma
	}

	async create(input: { jti: string; event: SessionEventType; device: string; exp?: number }): Promise<void> {
		return this.createFromJtiHash({
			jtiHash: hashSessionJti(input.jti),
			event: input.event,
			device: input.device,
			exp: input.exp,
		})
	}

	async createFromJtiHash(input: {
		jtiHash: string
		event: SessionEventType
		device: string
		exp?: number
	}): Promise<void> {
		try {
			await this.prisma.sessionEvent.create({
				data: {
					token: input.jtiHash,
					event: input.event,
					device: input.device,
					exp: input.exp ? new Date(input.exp * 1000) : null,
				},
			})
		} catch (error: unknown) {
			throw new RepositoryError('Failed to create session event', error)
		}
	}

	async existsForJti(jti: string): Promise<boolean> {
		try {
			const event = await this.prisma.sessionEvent.findFirst({
				where: { token: hashSessionJti(jti) },
				select: { id: true },
			})
			return event !== null
		} catch (error: unknown) {
			throw new RepositoryError('Failed to check session event', error)
		}
	}
}
