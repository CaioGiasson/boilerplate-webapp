const { listBreakingChanges, migrateOnline, migrateStopped } = require('../../scripts/lib/dbMigration.cjs')

type Options = { runCommand: jest.Mock; dryRun: boolean; log: (message: string) => void }

/** Passo com uma mudança pendente, que deixa de existir depois de escrita. */
const step = (name: string) => {
	let pending = true
	return async ({ runCommand, dryRun, log }: Options) => {
		if (!pending) return
		log(name)
		if (dryRun) return
		await runCommand({ update: name })
		pending = false
	}
}

const options = (dryRun = false) => ({ runCommand: jest.fn().mockResolvedValue({ ok: 1 }), dryRun, log: jest.fn() })

describe('migração do banco', () => {
	it('com o app no ar, só preenche', async () => {
		const run = options()
		expect(await migrateOnline(run, { breaking: [], fill: [step('preenche')] })).toEqual([])
		expect(run.runCommand).toHaveBeenCalledWith({ update: 'preenche' })
	})

	it('com o app no ar, não escreve nada se algo exige o app parado', async () => {
		const run = options()
		expect(await migrateOnline(run, { breaking: [step('renomeia')], fill: [step('preenche')] })).toEqual([
			'renomeia',
		])
		expect(run.runCommand).not.toHaveBeenCalled()
	})

	it('com o app parado, faz tudo na ordem, e a segunda vez não escreve', async () => {
		const steps = { breaking: [step('renomeia')], fill: [step('preenche')] }
		const run = options()
		await migrateStopped(run, steps)
		await migrateStopped(run, steps)
		expect(run.runCommand.mock.calls).toEqual([[{ update: 'renomeia' }], [{ update: 'preenche' }]])
		expect(await listBreakingChanges(run, steps)).toEqual([])
	})

	it('a simulação não escreve', async () => {
		const run = options(true)
		await migrateStopped(run, { breaking: [step('renomeia')], fill: [step('preenche')] })
		expect(run.log).toHaveBeenCalledTimes(2)
		expect(run.runCommand).not.toHaveBeenCalled()
	})
})
