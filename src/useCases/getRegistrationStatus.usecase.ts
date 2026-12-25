import UseCaseMasterPort, { type Injectables } from '@/masterPorts/UseCase.masterport'
import { isLoginRestricted } from '@/useCases/shared/loginRestriction'

type Output = { open: boolean }

/** Se a tela de cadastro abre. Com o login restrito, quem opera cria as contas. */
export default class GetRegistrationStatus extends UseCaseMasterPort<void, Output> {
	protected override get transactional(): boolean {
		return false
	}

	async validate(): Promise<void> {}

	async execute(_input: void, { prisma }: Injectables): Promise<Output> {
		return { open: !(await isLoginRestricted(prisma)) }
	}
}
