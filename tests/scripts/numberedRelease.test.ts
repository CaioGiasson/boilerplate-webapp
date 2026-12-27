import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { checkRelease, planRelease, waitForCommit } = require('../../.github/scripts/release.cjs')

const previousDir = process.cwd()
let dir: string

const git = (...args: string[]) =>
	execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.test', ...args], {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'ignore'],
	}).trim()

const commit = (...messages: string[]) => {
	git('commit', '--allow-empty', '--no-verify', '--no-gpg-sign', ...messages.flatMap((message) => ['-m', message]))
	return git('rev-parse', 'HEAD')
}

/** PR com um commit próprio, juntada na main. Devolve o merge e o commit de dentro dela. */
const mergePullRequest = (number: number, title: string) => {
	git('checkout', '-q', '-b', `pr-${number}`)
	const inner = commit(`trabalho da ${number}`)
	git('checkout', '-q', 'main')
	const subject = `Merge pull request #${number} from dono/pr-${number}`
	git('merge', '-q', '--no-ff', '--no-verify', '--no-gpg-sign', '-m', subject, '-m', title, `pr-${number}`)
	return { inner, merge: git('rev-parse', 'HEAD') }
}

const release = (tag_name: string, prerelease = false) => ({ tag_name, prerelease, draft: false })
const publishMain = () => git('update-ref', 'refs/remotes/origin/main', 'main')

beforeEach(() => {
	dir = mkdtempSync(path.join(tmpdir(), 'release-'))
	process.chdir(dir)
	git('init', '-q', '-b', 'main')
	commit('antes dos slots')
	mkdirSync('deploy/vm', { recursive: true })
	writeFileSync('deploy/vm/auto-update.sh', '')
	git('add', '.')
	commit('slots')
})

afterEach(() => {
	process.chdir(previousDir)
	rmSync(dir, { recursive: true, force: true })
})

describe('planRelease', () => {
	it('lista tudo na primeira release, uma linha por PR', () => {
		const { merge } = mergePullRequest(7, 'Busca por nome')
		commit('Legendas maiores (#8)')
		publishMain()

		const plan = planRelease({ commit: '', releases: [] })

		expect(plan.tag).toBe('v1')
		expect(plan.sha).toBe(git('rev-parse', 'main'))
		expect(plan.notes).toContain('- Legendas maiores (#8)\n- Busca por nome (#7)\n')
		expect(plan.notes).not.toContain('trabalho da 7')
		expect(plan.notes).not.toContain(merge)
	})

	it('começa na última confirmada, e não repete o número da que não foi ao ar', () => {
		mergePullRequest(1, 'Primeira')
		git('tag', 'v1')
		mergePullRequest(2, 'Segunda')
		git('tag', 'v2')
		mergePullRequest(3, 'Terceira')
		publishMain()

		const { tag, notes } = planRelease({ commit: '', releases: [release('v2', true), release('v1')] })

		expect(tag).toBe('v3')
		expect(notes).toContain('desde a v1')
		expect(notes).toContain('- Terceira (#3)\n- Segunda (#2)\n')
		expect(notes).not.toContain('Primeira (#1)')
	})

	it('ordena os números como números', () => {
		git('tag', 'v9')
		mergePullRequest(1, 'Uma')
		git('tag', 'v10')
		mergePullRequest(2, 'Outra')
		publishMain()

		const { tag, notes } = planRelease({ commit: '', releases: [release('v9'), release('v10')] })

		expect(tag).toBe('v11')
		expect(notes).toContain('desde a v10')
	})

	it('deixa para a próxima o que veio depois do commit escolhido', () => {
		const { merge } = mergePullRequest(1, 'Entra')
		mergePullRequest(2, 'Fica para depois')
		publishMain()

		const { sha, notes } = planRelease({ commit: ` ${merge.slice(0, 10)} `, releases: [] })

		expect(sha).toBe(merge)
		expect(notes).not.toContain('Fica para depois')
	})

	it('recusa o que não é um commit publicável da main', () => {
		const old = git('rev-parse', 'main~1')
		const { inner, merge } = mergePullRequest(1, 'Uma')
		git('tag', 'v1')
		publishMain()
		const plan =
			(value: string, releases: object[] = []) =>
			() =>
				planRelease({ commit: value, releases })

		expect(plan('main; rm -rf /')).toThrow('de 7 a 40')
		expect(plan('abcdef1234')).toThrow('Não achei')
		expect(plan(inner)).toThrow('não é um commit da main')
		expect(plan(old)).toThrow('sem parar o site')
		expect(plan(merge, [release('v1')])).toThrow('Nada entrou')
		expect(plan(git('rev-parse', 'main~1'), [release('v1')])).toThrow('rollback')
	})
})

describe('checkRelease', () => {
	const page = (tag_name: string, target_commitish: string) => ({ tag_name, target_commitish })

	it('diz se a página já existe, para repetir o job', () => {
		expect(checkRelease({ tag: 'v2', sha: 'x', releases: [page('v1', 'a')] })).toBe(false)
		expect(checkRelease({ tag: 'v2', sha: 'x', releases: [page('v1', 'a'), page('v2', 'x')] })).toBe(true)
	})

	it('recusa repetir uma execução antiga', () => {
		expect(() => checkRelease({ tag: 'v2', sha: 'x', releases: [page('v2', 'y')] })).toThrow('outro commit')
		expect(() => checkRelease({ tag: 'v9', sha: 'x', releases: [page('v9', 'x'), page('v10', 'y')] })).toThrow(
			'v10'
		)
	})
})

describe('waitForCommit', () => {
	const answer = (commitSha: string, ok = true) => ({
		ok,
		status: ok ? 200 : 503,
		json: async () => ({ success: ok, data: { commit: commitSha } }),
	})
	const wait = (request: jest.Mock, minutes = 1) =>
		waitForCommit({ url: 'https://site.test', sha: 'novo', minutes, intervalMs: 1, log: jest.fn(), request })

	it('espera a versão nova, mesmo com falhas no caminho', async () => {
		const request = jest
			.fn()
			.mockResolvedValueOnce(answer('antigo'))
			.mockRejectedValueOnce(new Error('caiu'))
			.mockResolvedValueOnce(answer('novo', false))
			.mockResolvedValue(answer('novo'))

		expect(await wait(request)).toEqual({ live: true, last: 'novo' })
		expect(request).toHaveBeenCalledTimes(6)
	})

	it('não confirma a versão que a VM devolveu logo depois da troca', async () => {
		const request = jest.fn().mockResolvedValue(answer('novo'))
		for (const seen of ['novo', 'novo', 'antigo']) request.mockResolvedValueOnce(answer(seen))

		expect(await wait(request)).toEqual({ live: true, last: 'novo' })
		expect(request).toHaveBeenCalledTimes(6)
	})

	it('diz o que está no ar quando o prazo acaba', async () => {
		expect(await wait(jest.fn().mockResolvedValue(answer('antigo')), 0)).toEqual({ live: false, last: 'antigo' })
	})
})
