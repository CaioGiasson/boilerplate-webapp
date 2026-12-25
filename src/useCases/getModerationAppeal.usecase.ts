import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { NotFoundError, ValidationError } from '@/errors'
import type { ModeratedContentType, ModerationStatus } from '@/constants/moderation'
import ModerationCaseRepository from '@/repositories/ModerationCase.repository'
import { verifyAppealToken } from '@/utils/appealToken'

type Input = { token: string }

export type ModerationAppealView = {
	contentType: ModeratedContentType
	status: ModerationStatus
	/** Motivo da decisão em vigor. `null` se o conteúdo não está mais removido. */
	reason: string | null
	decidedAt: string | null
	/** O que a própria pessoa escreveu no recurso. */
	appealText: string | null
}

/**
 * O que a página do recurso mostra ao dono, sem sessão: o link assinado é a credencial. Funciona com o módulo
 * desligado, porque desligar não desfaz as remoções. Não diz quem denunciou nem quem decidiu.
 */
export default class GetModerationAppeal extends UseCaseMasterPort<Input, ModerationAppealView> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(input: Input): Promise<void> {
		if (!input.token?.trim()) throw new ValidationError('Token is required')
	}

	async execute(input: Input, { prisma }: Injectables): Promise<ModerationAppealView> {
		const { contentType, contentId } = await verifyAppealToken(input.token)
		const found = await new ModerationCaseRepository(prisma).findByContent(contentType, contentId)
		if (!found) throw new NotFoundError('Case not found')

		const isRemoved = found.status !== 'open' && found.status !== 'dismissed'
		const last = isRemoved ? found.decisions.at(-1) : undefined
		return {
			contentType,
			// O dono não fica sabendo que há denúncia em análise.
			status: isRemoved ? found.status : 'dismissed',
			reason: last?.reason ?? null,
			decidedAt: last?.createdAt.toISOString() ?? null,
			appealText: isRemoved ? found.appealText : null,
		}
	}
}
