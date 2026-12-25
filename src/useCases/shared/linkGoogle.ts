import type { Injectables } from '@/masterPorts/UseCase.masterport'
import AuditEventRepository from '@/repositories/AuditEvent.repository'
import UserRepository, { type UserEntity } from '@/repositories/User.repository'

/** Vincula o Google e registra na auditoria se foi automático ou com a senha (ADR-010). */
export async function linkGoogle(
	user: UserEntity,
	googleSub: string,
	method: 'automatic' | 'password',
	injectables: Injectables
): Promise<UserEntity> {
	const linked = await new UserRepository(injectables.prisma).linkGoogle(user.id, googleSub)
	await new AuditEventRepository(injectables.prisma).record({
		action: 'user.google_linked',
		actorType: 'user',
		actorId: user.id,
		targetUserId: user.id,
		metadata: { method },
	})
	return linked
}
