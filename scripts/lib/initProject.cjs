/**
 * Regras do `init-project` (CommonJS, sem TypeScript): renomeia o boilerplate para o sistema novo.
 * Funções puras; a leitura/escrita de arquivos fica em `scripts/init-project.mjs`.
 * Testado em `tests/scripts/initProject.test.ts`.
 */
const { createHash, randomBytes } = require('node:crypto')

const DEFAULT_SLUG = 'boilerplate-webapp'
const DEFAULT_PRIVACY_OFFICER = 'Caio Felipe Giasson'
const DEFAULT_PRIVACY_EMAIL = 'cainitech@gmail.com'

const MONGO_PASSWORD_PLACEHOLDER = 'change-me-generate-with-openssl-rand-base64-24'
const JWT_SECRET_PLACEHOLDER = 'change-me-in-production-use-a-long-random-string'

const LOCALES = ['pt', 'en', 'es']
const LEGAL_MARKDOWN_FILES = ['privacy', 'terms'].flatMap((doc) =>
	LOCALES.map((locale) => `content/legal/${doc}.${locale}.md`)
)
const LEGAL_FILES = ['src/constants/legal.ts', ...LEGAL_MARKDOWN_FILES]
const TEXT_CATALOGS = LOCALES.map((locale) => `src/constants/texts/${locale}.ts`)
const CONTEXT_FILES = [
	'CONTEXT.md',
	'CONTEXT-ARCHITECTURE.md',
	'CONTEXT-CODE.md',
	'CONTEXT-DS.md',
	'CONTEXT-ENTITIES.md',
	'AGENTS.md',
]
/** Fica no `CONTEXT.md` até alguém descrever o produto: todo agente que ler o arquivo vê. */
const CONTEXT_TODO =
	'> **Pendente:** este texto ainda descreve o boilerplate. Troque pelo seu produto seguindo ' +
	'[`docs/guidelines/CONTEXT_FILES.md`](docs/guidelines/CONTEXT_FILES.md#projeto-novo-criado-a-partir-do-boilerplate) e apague este aviso.'
const SLUG_FILES = [
	'src/config/env.ts',
	'tests/config/env.test.ts',
	'.env.example',
	'deploy/cron/cronjob-retention-purge.yaml',
	'scripts/cron/run.mjs',
]

/**
 * @param {string} name
 * @returns {string} slug minúsculo, sem acentos, com hífens
 */
function slugify(name) {
	return name
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
}

/** @param {string} value nome IANA, como `America/Manaus` */
function isValidTimeZone(value) {
	try {
		new Intl.DateTimeFormat('en', { timeZone: value })
		return true
	} catch {
		return false
	}
}

/** @param {string} value */
function escapeSingleQuoted(value) {
	return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
}

/**
 * @typedef {{ file: string, pattern: RegExp, replace: (match: string, ...groups: string[]) => string }} Rule
 */

/**
 * @param {{ name: string, slug: string, privacyOfficer?: string, privacyEmail?: string, timeZone?: string }} options
 * @returns {Rule[]}
 */
function buildRules({ name, slug, privacyOfficer, privacyEmail, timeZone }) {
	/** @type {Rule[]} */
	const rules = [
		{ file: 'package.json', pattern: /"name": "boilerplate-webapp"/, replace: () => `"name": "${slug}"` },
		{ file: 'package-lock.json', pattern: /"name": "boilerplate-webapp"/g, replace: () => `"name": "${slug}"` },
		{
			file: 'src/constants/app.ts',
			pattern: /APP_NAME = 'App'/,
			replace: () => `APP_NAME = '${escapeSingleQuoted(name)}'`,
		},
		...TEXT_CATALOGS.map((file) => ({
			file,
			pattern: /(app: \{\s*name: )'App'/,
			replace: (_match, prefix) => `${prefix}'${escapeSingleQuoted(name)}'`,
		})),
		...SLUG_FILES.map((file) => ({ file, pattern: new RegExp(DEFAULT_SLUG, 'g'), replace: () => slug })),
		{ file: 'README.md', pattern: /^# Boilerplate Webapp$/m, replace: () => `# ${name}` },
		...CONTEXT_FILES.map((file) => ({
			file,
			pattern: /^(# .*)Boilerplate Webapp$/m,
			replace: (_match, prefix) => `${prefix}${name}`,
		})),
		{
			file: 'CONTEXT.md',
			pattern: /(## O que o produto é\n\n)(Um \*\*starter\*\* )/,
			replace: (_match, title, text) => `${title}${CONTEXT_TODO}\n\n${text}`,
		},
		{
			file: '.env.example',
			pattern: /EMAIL_FROM_NAME="App"/,
			replace: () => `EMAIL_FROM_NAME="${name.replace(/"/g, '')}"`,
		},
		...LEGAL_MARKDOWN_FILES.map((file) => ({ file, pattern: /\bApp\b/g, replace: () => name })),
	]

	if (privacyOfficer) {
		for (const file of LEGAL_FILES) {
			rules.push({ file, pattern: new RegExp(DEFAULT_PRIVACY_OFFICER, 'g'), replace: () => privacyOfficer })
		}
	}
	if (privacyEmail) {
		for (const file of LEGAL_FILES) {
			rules.push({ file, pattern: /cainitech@gmail\.com/g, replace: () => privacyEmail })
		}
	}

	if (timeZone) {
		rules.push({
			file: 'src/constants/app.ts',
			pattern: /APP_TIME_ZONE = '[^']*'/,
			replace: () => `APP_TIME_ZONE = '${timeZone}'`,
		})
	}

	return rules
}

/**
 * Aplica as regras em memória.
 * @param {(file: string) => string | null} readFile devolve `null` quando o arquivo não existe
 * @param {Rule[]} rules
 * @returns {{ changed: Map<string, string>, unmatched: Array<{ file: string, pattern: string }>, missing: string[] }}
 */
function applyRules(readFile, rules) {
	/** @type {Map<string, string>} */
	const current = new Map()
	/** @type {Map<string, string>} */
	const original = new Map()
	/** @type {string[]} */
	const missing = []
	/** @type {Array<{ file: string, pattern: string }>} */
	const unmatched = []

	for (const rule of rules) {
		if (!current.has(rule.file)) {
			const content = readFile(rule.file)
			if (content === null) {
				if (!missing.includes(rule.file)) missing.push(rule.file)
				continue
			}
			current.set(rule.file, content)
			original.set(rule.file, content)
		}
		const before = current.get(rule.file)
		if (before === undefined) continue
		const after = before.replace(rule.pattern, rule.replace)
		if (after === before) {
			unmatched.push({ file: rule.file, pattern: String(rule.pattern) })
		}
		current.set(rule.file, after)
	}

	/** @type {Map<string, string>} */
	const changed = new Map()
	for (const [file, content] of current) {
		if (content !== original.get(file)) changed.set(file, content)
	}
	return { changed, unmatched, missing }
}

/**
 * Portas do projeto no host, derivadas do slug: não dependem de qual projeto está no ar quando o `.env` é criado.
 * As faixas evitam as portas padrão (3000, 27017, 27717) e a dos testes E2E (3100).
 * @param {string} slug
 * @returns {{ serverPort: number, mongoPort: number }}
 */
function portsFor(slug) {
	const offset = createHash('sha256').update(slug).digest().readUInt32BE(0) % 800
	return { serverPort: 3200 + offset, mongoPort: 27800 + offset }
}

/**
 * Variáveis do `.env` que separam este projeto dos outros na mesma máquina.
 * @param {{ slug: string, mongoPort: number, serverPort: number }} project
 * @returns {Record<string, string>}
 */
function projectEnv({ slug, mongoPort, serverPort }) {
	return {
		COMPOSE_PROJECT_NAME: `"${slug}"`,
		MONGO_PORT: String(mongoPort),
		MONGO_DATABASE: `"${slug}"`,
		APP_BASE_URL: `"http://localhost:${serverPort}"`,
		SERVER_PORT: String(serverPort),
	}
}

/**
 * Gera o conteúdo do `.env` a partir do `.env.example`: segredos aleatórios, nomes e portas do projeto.
 * @param {string} example
 * @param {{ slug: string, mongoPort: number, serverPort: number }} project
 * @param {(bytes: number) => string} [random] base64url de N bytes aleatórios
 */
function generateEnvFromExample(example, project, random = (bytes) => randomBytes(bytes).toString('base64url')) {
	let env = example
		.replaceAll(MONGO_PASSWORD_PLACEHOLDER, random(24))
		.replaceAll(JWT_SECRET_PLACEHOLDER, random(48))
		.replace(/localhost:3000(?!\d)/g, `localhost:${project.serverPort}`)
		.replace(/@localhost:27717\/mongo\b/g, `@localhost:${project.mongoPort}/${project.slug}`)
	for (const [key, value] of Object.entries(projectEnv(project))) {
		// Aceita a linha comentada: no exemplo, o que é opcional vem com `# `.
		env = env.replace(new RegExp(`^(# )?${key}=.*$`, 'm'), `${key}=${value}`)
	}
	return env
}

/**
 * Linhas a acertar num `.env` que já existe (nunca é sobrescrito).
 * @param {string} env
 * @param {{ slug: string, mongoPort: number, serverPort: number }} project
 * @returns {string[]}
 */
function missingProjectEnv(env, project) {
	const unquote = (value) => value.trim().replace(/^(['"])(.*)\1$/, '$2')
	return Object.entries(projectEnv(project))
		.filter(([key, value]) => {
			const current = env.match(new RegExp(`^${key}=(.*)$`, 'm'))
			return !current || unquote(current[1]) !== unquote(value)
		})
		.map(([key, value]) => `${key}=${value}`)
}

/** `admin`, `config` e `local` são bancos do MongoDB, sem transação; `e2e` é o banco dos testes. */
const RESERVED_SLUGS = ['admin', 'config', 'e2e', 'local']

/**
 * O slug também vira nome de banco (até 63 caracteres) e do projeto do Compose.
 * @param {string} slug
 */
function isValidSlug(slug) {
	return /^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) && !RESERVED_SLUGS.includes(slug)
}

module.exports = {
	DEFAULT_PRIVACY_OFFICER,
	DEFAULT_PRIVACY_EMAIL,
	slugify,
	buildRules,
	applyRules,
	generateEnvFromExample,
	missingProjectEnv,
	isValidSlug,
	isValidTimeZone,
	portsFor,
}
