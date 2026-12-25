/**
 * `mongodump` e `mongorestore` para `db:backup` e `db:restore`: o programa instalado na máquina ou, sem ele, o da
 * imagem do MongoDB no Docker. Testado em `tests/scripts/mongoTools.test.ts`.
 */
const { spawn, spawnSync } = require('node:child_process')
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { once } = require('node:events')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pipeline } = require('node:stream/promises')

const MONGO_IMAGE = 'mongo:7.0'
/** No Docker a configuração nasce dentro do container: nem toda instalação enxerga a pasta temporária da máquina. */
const RUN_IN_CONTAINER = 'printf %s "$TOOL_CONFIG" > /tmp/tool.yaml && exec "$0" --config /tmp/tool.yaml "$@"'
/** Quem autentica nestes mecanismos não é um banco. */
const EXTERNAL_AUTH = /^(MONGODB-(AWS|X509|OIDC)|GSSAPI|PLAIN)$/i

/** Separa a URL: `new URL` não aceita a lista de servidores de um replica set (`a:1,b:2`). */
function splitUrl(databaseUrl, { databaseRequired = true } = {}) {
	const match = databaseUrl
		.trim()
		.match(/^(mongodb(?:\+srv)?:\/\/)(?:([^@/]*)@)?([^@/?]+)(?:\/([^@/?]*))?(?:\?(.*))?$/)
	if (!match)
		throw new Error(
			'DATABASE_URL não é uma URL do MongoDB. Se a senha tem @ : / ? # [ ] %, codifique esses caracteres.'
		)
	const [, protocol, credentials, hosts, database = '', query = ''] = match
	if (!database && databaseRequired) throw new Error('DATABASE_URL não diz o nome do banco.')
	return { protocol, credentials, hosts, database: decodeURIComponent(database), params: new URLSearchParams(query) }
}

/**
 * @param {string} databaseUrl
 * @returns {{ hosts: string, database: string }} o que pode aparecer no terminal (sem usuário nem senha)
 */
function describeTarget(databaseUrl) {
	const { hosts, database } = splitUrl(databaseUrl)
	return { hosts, database }
}

/**
 * URL do servidor, sem o banco: com ele, o `mongorestore` ignoraria um backup feito de um banco com outro nome.
 * @param {string} databaseUrl
 */
function serverUrl(databaseUrl) {
	const { protocol, credentials, hosts, database, params } = splitUrl(databaseUrl)
	const option = (name) => [...params].find(([key]) => key.toLowerCase() === name)?.[1]
	// Sem `authSource`, quem autentica é o banco da URL, que sai dela aqui.
	const databaseAuthenticates = protocol === 'mongodb://' && !EXTERNAL_AUTH.test(option('authmechanism') ?? '')
	if (credentials && databaseAuthenticates && !option('authsource')) params.set('authSource', database)
	return `${protocol}${credentials ? `${credentials}@` : ''}${hosts}/?${params}`
}

/** No Docker do Windows e do macOS, `localhost` é o container; no Linux ele usa a rede da máquina. */
function forContainer(url, platform) {
	if (platform === 'linux') return url
	const { protocol, credentials, hosts, params } = splitUrl(url, { databaseRequired: false })
	const reachable = hosts.replace(/(^|,)(localhost|127\.0\.0\.1|\[::1\])(?=:|,|$)/g, '$1host.docker.internal')
	// O replica set responde com o próprio endereço, `localhost`, e o container o procuraria em si mesmo.
	if (reachable !== hosts && !hosts.includes(',')) params.set('directConnection', 'true')
	return `${protocol}${credentials ? `${credentials}@` : ''}${reachable}/?${params}`
}

const isInstalled = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0

/** @returns {'local' | 'docker'} onde rodar a ferramenta */
function resolveTool(tool, installed = isInstalled) {
	if (installed(tool, ['--version'])) return 'local'
	if (installed('docker', ['version'])) return 'docker'
	throw new Error(`Instale o ${tool} (MongoDB Database Tools) ou deixe o Docker rodando.`)
}

/** A URL tem a senha, e a linha de comando aparece na lista de processos: ela vai por arquivo ou por variável. */
function prepareCommand(tool, databaseUrl, dir) {
	const toYaml = (url) => `uri: ${JSON.stringify(url)}\n`
	const url = serverUrl(databaseUrl)
	if (resolveTool(tool) === 'local') {
		const configPath = join(dir, 'config.yaml')
		writeFileSync(configPath, toYaml(url), { mode: 0o600 })
		return { command: tool, args: ['--config', configPath], env: process.env }
	}
	const network = process.platform === 'linux' ? ['--network', 'host'] : []
	const container = ['run', '--rm', '-i', ...network, '-e', 'TOOL_CONFIG', '--entrypoint', 'sh', MONGO_IMAGE]
	return {
		command: 'docker',
		args: [...container, '-c', RUN_IN_CONTAINER, tool],
		env: { ...process.env, TOOL_CONFIG: toYaml(forContainer(url, process.platform)) },
	}
}

/**
 * Roda a ferramenta com o arquivo do backup ligado à entrada ou à saída dela.
 * @param {'mongodump' | 'mongorestore'} tool
 * @param {{ databaseUrl: string, args: string[], input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} options
 */
async function runMongoTool(tool, { databaseUrl, args, input, output }) {
	const dir = mkdtempSync(join(tmpdir(), 'mongo-tools-'))
	let child
	// Sem tratar o sinal, o Node sairia na hora e deixaria no disco a senha e o backup pela metade.
	const interrupt = () => child?.kill()
	process.on('SIGINT', interrupt)
	process.on('SIGTERM', interrupt)
	try {
		const { command, args: commandArgs, env } = prepareCommand(tool, databaseUrl, dir)
		child = spawn(command, [...commandArgs, ...args], {
			env,
			stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'inherit', 'inherit'],
		})
		const [[code]] = await Promise.all([
			once(child, 'close'),
			output && pipeline(child.stdout, output),
			// A ferramenta pode recusar o arquivo e sair antes de ler tudo: o código de saída conta o erro.
			input && pipeline(input, child.stdin).catch((error) => ignoreClosedPipe(error)),
		])
		if (code !== 0) throw new Error(`${tool} não terminou (${code === null ? 'interrompido' : `código ${code}`}).`)
	} finally {
		process.off('SIGINT', interrupt)
		process.off('SIGTERM', interrupt)
		rmSync(dir, { recursive: true, force: true })
	}
}

function ignoreClosedPipe(error) {
	if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error
}

module.exports = { describeTarget, forContainer, resolveTool, runMongoTool, serverUrl }
