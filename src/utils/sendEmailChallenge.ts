import LogManager from '@/managers/Log.manager'
import UserRepository, { type UserEntity } from '@/repositories/User.repository'
import type { EmailPort } from '@/services/Email/email.port'
import { getRootPrismaClient } from '@/utils/workUnitPhases'

/**
 * Envia o código de um desafio já gravado (use em `afterCommit`). Se o envio falhar, o desafio anterior volta a valer,
 * a menos que outro pedido o tenha trocado nesse meio-tempo, e o erro do envio segue para quem chamou.
 */
export async function sendEmailChallenge(params: {
	emailService: EmailPort
	message: Parameters<EmailPort['send']>[0]
	/** Usuário como estava antes de o desafio ser gravado. */
	previous: UserEntity
	/** Hash do código que vai neste e-mail. */
	sentHash: string
}): Promise<void> {
	try {
		await params.emailService.send(params.message)
	} catch (error: unknown) {
		try {
			await new UserRepository(getRootPrismaClient()).restoreEmailChallenge(params.sentHash, params.previous)
		} catch (restoreError: unknown) {
			LogManager.error('Failed to restore the previous email challenge', restoreError)
		}
		throw error
	}
}
