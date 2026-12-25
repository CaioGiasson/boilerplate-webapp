import * as Db from '@/managers/Db.manager'
import UseCaseMasterPort, { type Injectables } from '@/masterPorts/UseCase.masterport'

const txClient = { name: 'tx' }
const rootClient = { name: 'root' }

class WriteUseCase extends UseCaseMasterPort<void, unknown> {
	protected async validate(): Promise<void> {}
	protected async execute(_input: void, injectables: Injectables): Promise<unknown> {
		return injectables.prisma
	}
}

class ReadUseCase extends WriteUseCase {
	protected override get transactional(): boolean {
		return false
	}
}

class InvalidUseCase extends WriteUseCase {
	protected override async validate(): Promise<void> {
		throw new Error('invalid')
	}
}

describe('UseCaseMasterPort', () => {
	const $transaction = jest.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(txClient))

	beforeEach(() => {
		jest.spyOn(Db, 'runInTransaction').mockImplementation($transaction as unknown as typeof Db.runInTransaction)
	})

	afterEach(() => {
		jest.restoreAllMocks()
	})

	it('abre transação por padrão e entrega o client dela', async () => {
		await expect(new WriteUseCase().run()).resolves.toBe(txClient)
		expect($transaction).toHaveBeenCalledTimes(1)
	})

	it('com transactional false não abre transação', async () => {
		jest.spyOn(Db, 'runWithoutTransaction').mockImplementation((async (fn: (client: unknown) => unknown) =>
			fn(rootClient)) as typeof Db.runWithoutTransaction)

		await expect(new ReadUseCase().run()).resolves.toBe(rootClient)
		expect($transaction).not.toHaveBeenCalled()
	})

	it('entrada inválida não chega ao banco', async () => {
		await expect(new InvalidUseCase().run()).rejects.toThrow('invalid')
		expect($transaction).not.toHaveBeenCalled()
	})
})
