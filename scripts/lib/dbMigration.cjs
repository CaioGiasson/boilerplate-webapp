/**
 * Migrações de dados do projeto. Guia: docs/operators/db-migrate.md
 *
 * Cada passo é `async ({ runCommand, dryRun, log }) => void`. Ele procura o que ainda falta mudar, chama `log` uma vez por
 * mudança e só escreve sem `dryRun`. Sem nada a mudar, não loga nem escreve: todos rodam em toda atualização.
 *
 * @typedef {{ runCommand: (command: object) => Promise<any>, dryRun: boolean, log: (message: string) => void }} Options
 * @typedef {(options: Options) => Promise<void>} Step
 */

/**
 * Renomeiam, apagam ou trocam o significado de um valor: a versão anterior do app não funcionaria com o banco mudado. Só
 * com o app parado e com confirmação.
 * @type {Step[]}
 */
const BREAKING_STEPS = []

/**
 * Preenchem o que falta, sem atrapalhar a versão anterior. Rodam com o app no ar, então cada escrita só pode valer se o
 * documento ainda está como foi lido.
 * @type {Step[]}
 */
const FILL_STEPS = []

const STEPS = { breaking: BREAKING_STEPS, fill: FILL_STEPS }

/** O que ainda exige o app parado, sem escrever nada. */
async function listBreakingChanges({ runCommand }, { breaking } = STEPS) {
	const pending = []
	for (const step of breaking) await step({ runCommand, dryRun: true, log: (message) => pending.push(message) })
	return pending
}

/** Tudo, com o app parado. @param {Options} options */
async function migrateStopped(options, steps = STEPS) {
	for (const step of [...steps.breaking, ...steps.fill]) await step(options)
}

/**
 * Só o que pode rodar com o app no ar. Havendo mudança que exige o app parado, não escreve nada e a devolve.
 * @param {Options} options
 * @returns {Promise<string[]>}
 */
async function migrateOnline(options, steps = STEPS) {
	const breaking = await listBreakingChanges(options, steps)
	if (breaking.length > 0) return breaking
	for (const step of steps.fill) await step(options)
	return []
}

module.exports = { listBreakingChanges, migrateOnline, migrateStopped }
