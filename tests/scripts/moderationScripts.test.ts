import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

/** Os scripts são módulos ESM, que o Jest não carrega: rodam no Node, com um banco falso. */
function runModule(script: string) {
	const args = ['--input-type=module', '--eval', script]
	return JSON.parse(execFileSync(process.execPath, args, { cwd: join(__dirname, '../..'), encoding: 'utf8' }))
}

const purge = (dryRun: boolean) =>
	runModule(`
		import { purgeDismissedCases } from './scripts/cron/jobs/retention-purge.mjs'
		const cutoff = new Date(2000)
		let cases = [
			{ id: 'velho', status: 'dismissed', updatedAt: new Date(1000) },
			{ id: 'recente', status: 'dismissed', updatedAt: new Date(3000) },
			{ id: 'removido', status: 'removed', updatedAt: new Date(1000) },
			{ id: 'aberto', status: 'open', updatedAt: new Date(1000) },
		]
		let reports = cases.map(({ id }) => ({ caseId: id }))
		const matches = (where) => (row) =>
			where.id ? where.id.in.includes(row.id) : row.status === where.status && row.updatedAt < where.updatedAt.lt
		const prisma = {
			moderationCase: {
				count: async ({ where }) => cases.filter(matches(where)).length,
				findMany: async ({ where }) => cases.filter(matches(where)),
				deleteMany: async ({ where }) => {
					const count = cases.filter(matches(where)).length
					cases = cases.filter((row) => !matches(where)(row))
					return { count }
				},
			},
			contentReport: {
				deleteMany: async ({ where }) => {
					reports = reports.filter(({ caseId }) => !where.caseId.in.includes(caseId))
				},
			},
		}
		const count = await purgeDismissedCases(prisma, cutoff, ${dryRun})
		console.log(JSON.stringify({ count, cases: cases.map(({ id }) => id), reports: reports.map(({ caseId }) => caseId) }))`)

describe('retenção dos casos de moderação', () => {
	it('apaga só o dispensado antigo, com as denúncias dele; dry-run só conta', () => {
		const kept = ['recente', 'removido', 'aberto']
		expect(purge(false)).toEqual({ count: 1, cases: kept, reports: kept })
		expect(purge(true)).toMatchObject({ count: 1, cases: ['velho', ...kept] })
	})
})

describe('conta banida nos scripts de acesso', () => {
	it('não vira admin nem é liberada, e nada é gravado', () => {
		const result = runModule(`
			import { allowLogin, promoteAdmin } from './scripts/lib/loginAccess.mjs'
			let writes = 0
			const write = async () => { writes += 1 }
			const user = { findUnique: async () => ({ id: 'u1', bannedAt: new Date() }), update: write, create: write }
			const prisma = { user, $transaction: write, auditEvent: { create: write } }
			const messages = []
			for (const run of [promoteAdmin, allowLogin]) await run(prisma, 'a@b.co').catch((e) => messages.push(e.message))
			console.log(JSON.stringify({ messages, writes }))`)
		expect(result).toEqual({
			messages: [expect.stringContaining('Conta banida'), expect.stringContaining('Conta banida')],
			writes: 0,
		})
	})
})
