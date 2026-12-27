// Passos do workflow Release (.github/workflows/release.yml), chamados pelo actions/github-script.
//
// Release confirmada = o site respondeu com o commit dela ou, em repositório sem site, a imagem foi publicada. Até lá, a
// página fica no GitHub como "pre-release". A próxima lista começa na última confirmada, então as PRs de uma versão que não
// foi ao ar aparecem de novo.
const { execFileSync } = require('node:child_process')

// As versões de antes deste arquivo não sabem trocar de slot nem dizem o commit em execução.
const REQUIRED_FILE = 'deploy/vm/auto-update.sh'

// Com 15 s entre elas, passa dos 20 s que a VM leva para conferir (PUBLIC_TIMEOUT_SECONDS em deploy/vm/project.sh).
const ANSWERS_IN_A_ROW = 3

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()

const gitSucceeds = (...args) => {
	try {
		execFileSync('git', args, { stdio: 'ignore' })
		return true
	} catch {
		return false
	}
}

const releaseNumber = (tag) => Number(/^v([1-9]\d*)$/.exec(tag)?.[1] ?? 0)

const highest = (tags) => Math.max(0, ...tags.map(releaseNumber))

/** O que entrou na main depois de `base` (ou desde o começo), do mais novo ao mais antigo: uma linha por PR. */
const listChanges = (base, sha) =>
	git('log', '--first-parent', '--format=%h%x1f%s%x1f%b%x1e', base ? `${base}..${sha}` : sha)
		.split('\x1e')
		.map((entry) => entry.trim())
		.filter(Boolean)
		.map((entry) => {
			const [shortSha, subject, body = ''] = entry.split('\x1f')
			const merge = /^Merge pull request #(\d+) from /.exec(subject)
			if (merge) return `- ${body.trim().split('\n')[0] || subject} (#${merge[1]})`
			// PR juntada em um commit só: o GitHub já põe o número no fim do título.
			return /\(#\d+\)$/.test(subject) ? `- ${subject}` : `- ${subject} (${shortSha}, sem PR)`
		})

/** Escolhe o commit e o número, e monta a lista. Lança um erro se a release não fizer sentido. */
const planRelease = ({ commit, releases }) => {
	const requested = commit.trim()
	if (requested && !/^[0-9a-f]{7,40}$/.test(requested)) {
		throw new Error('O commit deve ter de 7 a 40 caracteres, só com números e letras de a até f.')
	}
	if (requested && !gitSucceeds('rev-parse', '--verify', '--quiet', `${requested}^{commit}`)) {
		throw new Error(`Não achei o commit ${requested}.`)
	}
	const sha = git('rev-parse', `${requested || 'origin/main'}^{commit}`)
	// Só os commits da própria main: um commit de dentro de uma PR publicaria metade dela.
	if (!git('rev-list', '--first-parent', 'origin/main').split('\n').includes(sha)) {
		throw new Error(`${sha} não é um commit da main. Use o do merge da última PR que deve entrar.`)
	}
	if (!gitSucceeds('cat-file', '-e', `${sha}:${REQUIRED_FILE}`)) {
		throw new Error(`${sha} é anterior à troca de versão sem parar o site e não pode ser publicado por aqui.`)
	}

	const confirmed = highest(releases.filter((item) => !item.draft && !item.prerelease).map((item) => item.tag_name))
	const previous = confirmed ? `v${confirmed}` : ''
	if (previous && !gitSucceeds('merge-base', '--is-ancestor', previous, sha)) {
		throw new Error(`${sha} é anterior à ${previous}. Para voltar versão, use o rollback na VM.`)
	}
	const changes = listChanges(previous, sha)
	if (!changes.length) throw new Error(`Nada entrou na main desde a ${previous}.`)

	const tag = `v${highest([...releases.map((item) => item.tag_name), ...git('tag', '--list').split('\n')]) + 1}`
	const notes = [
		previous ? `O que entrou desde a ${previous}:` : 'Primeira release: tudo o que entrou na main até aqui.',
		'',
		...changes,
		'',
		`Commit: ${sha}`,
	].join('\n')
	return { sha, tag, notes }
}

/**
 * Antes de publicar: uma execução antiga repetida ("Re-run") não pode trocar o commit de um número nem pôr de volta uma
 * versão mais velha. Devolve se a página da release já existe.
 */
const checkRelease = ({ tag, sha, releases }) => {
	const newest = highest(releases.map((item) => item.tag_name))
	if (newest > releaseNumber(tag))
		throw new Error(`Já existe a v${newest}, mais nova que a ${tag}. Faça uma release nova.`)
	const page = releases.find((item) => item.tag_name === tag)
	if (page && page.target_commitish !== sha) throw new Error(`A ${tag} já é de outro commit. Faça uma release nova.`)
	return Boolean(page)
}

/**
 * Espera o endereço público responder com o commit. Devolve o último que respondeu, se o prazo acabar.
 * Exige respostas seguidas: logo depois da troca, a VM ainda confere a versão nova e pode devolver as visitas.
 */
const waitForCommit = async ({ url, sha, minutes, log, intervalMs = 15_000, request = fetch }) => {
	const deadline = Date.now() + minutes * 60_000
	let last = ''
	let inARow = 0
	for (;;) {
		let current
		try {
			const response = await request(url, { signal: AbortSignal.timeout(10_000), cache: 'no-store' })
			const body = await response.json()
			current = response.ok
				? body.data?.commit || body.commit || 'uma versão que não diz o commit'
				: `HTTP ${response.status}`
		} catch (error) {
			current = `sem resposta (${error.message})`
		}
		inARow = current === sha ? inARow + 1 : 0
		if (inARow === ANSWERS_IN_A_ROW) return { live: true, last: sha }
		if (current !== last) log(`No ar agora: ${current}`)
		last = current
		if (Date.now() + intervalMs > deadline) return { live: false, last }
		await new Promise((resolve) => setTimeout(resolve, intervalMs))
	}
}

module.exports = { checkRelease, planRelease, waitForCommit }
