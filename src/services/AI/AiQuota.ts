import { TooManyRequestsError } from '@/errors'
import { runWithoutTransaction } from '@/managers/Db.manager'
import AiLogRepository from '@/repositories/AiLog.repository'
import type { AiQuotaPort } from '@/services/AI/ai.port'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Cota de tokens por pessoa nas últimas 24 horas, somada do `AiLog`. É conferida antes da chamada, que pode
 * ultrapassá-la, assim como as que estão em andamento: o consumo só é gravado quando cada uma termina.
 */
export default class AiQuota implements AiQuotaPort {
	constructor(private readonly dailyTokens: number) {}

	async assertAvailable(userId: string): Promise<void> {
		const since = new Date(Date.now() - DAY_MS)
		const used = await runWithoutTransaction((client) =>
			new AiLogRepository(client).sumTokensByUserSince({ userId, since })
		)
		if (used >= this.dailyTokens) {
			throw new TooManyRequestsError('Daily AI limit reached. Try again later.')
		}
	}
}
