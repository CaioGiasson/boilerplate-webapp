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
const CONFIG_IN_CONTAINER = '/tmp/mongo-tools.yaml'

/** Separa a URL: `new URL` não aceita a lista de servidores de um replica set (`a:1,b:2`). */
function splitUrl(databaseUrl) {
	const match = databaseUrl.trim().match(/^(mongodb(?:\+srv)?:\/\/)(?:([^@/]*)@)?([^/?]+)(?:\/([^?]*))?(?:\?(.*))?$/)
	if (!match) throw new Error('DATABASE_URL não é uma URL do MongoDB.')
	const [, protocol, credentials, hosts, database = '', query = ''] = match
	if (!database) throw new Error('DATABASE_URL não diz o nome do banco.')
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
	// Sem `authSource`, quem autentica é o banco da URL, que sai dela aqui.
	if (credentials && protocol === 'mongodb://' && !params.has('authSource')) params.set('authSource', database)
	return `${protocol}${credentials ? `${credentials}@` : ''}${hosts}/?${params}`
}

/** No Docker do Windows e do macOS, `localhost` é o container; no Linux ele usa a rede da máquina. */
function forContainer(url, platform) {
	if (platform === 'linux') return url
	return url.replace(/([/@,])(localhost|127\.0\.0\.1)(?=[:,/])/g, '$1host.docker.internal')
}

const isInstalled = (command, args) => spawnSync(command, args, { stdio: 'ignore' }).status === 0

/** @returns {{ command: string, args: string[] }} */
function resolveTool(tool, configPath, { platform = process.platform, installed = isInstalled } = {}) {
	if (installed(tool, ['--version'])) return { command: tool, args: ['--config', configPath] }
	if (!installed('docker', ['version'])) {
		throw new Error(`Instale o ${tool} (MongoDB Database Tools) ou deixe o Docker rodando.`)
	}
	const network = platform === 'linux' ? ['--network', 'host'] : []
	const mount = ['-v', `${configPath}:${CONFIG_IN_CONTAINER}:ro`]
	return {
		command: 'docker',
		// Sem o entrypoint da imagem: ele troca para um usuário que não lê o arquivo de configuração.
		args: [
			...['run', '--rm', '-i', ...network, ...mount, '--entrypoint', tool, MONGO_IMAGE],
			...['--config', CONFIG_IN_CONTAINER],
		],
	}
}

/**
 * Roda a ferramenta com o arquivo do backup ligado à entrada ou à saída dela.
 * @param {'mongodump' | 'mongorestore'} tool
 * @param {{ databaseUrl: string, args: string[], input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} options
 */
async function runMongoTool(tool, { databaseUrl, args, input, output }) {
	const dir = mkdtempSync(join(tmpdir(), 'mongo-tools-'))
	try {
		// Num arquivo só do usuário: na linha de comando, a senha apareceria na lista de processos.
		const configPath = join(dir, 'config.yaml')
		const { command, args: toolArgs } = resolveTool(tool, configPath)
		const url =
			command === 'docker' ? forContainer(serverUrl(databaseUrl), process.platform) : serverUrl(databaseUrl)
		writeFileSync(configPath, `uri: ${JSON.stringify(url)}\n`, { mode: 0o600 })

		const child = spawn(command, [...toolArgs, ...args], {
			stdio: [input ? 'pipe' : 'ignore', output ? 'pipe' : 'inherit', 'inherit'],
		})
		const [[code]] = await Promise.all([
			once(child, 'close'),
			output && pipeline(child.stdout, output),
			// A ferramenta pode recusar o arquivo e sair antes de ler tudo: o código de saída conta o erro.
			input && pipeline(input, child.stdin).catch((error) => ignoreClosedPipe(error)),
		])
		if (code !== 0) throw new Error(`${tool} terminou com erro (código ${code}).`)
	} finally {
		rmSync(dir, { recursive: true, force: true })
	}
}

function ignoreClosedPipe(error) {
	if (error.code !== 'EPIPE' && error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error
}

module.exports = { describeTarget, forContainer, resolveTool, runMongoTool, serverUrl }
