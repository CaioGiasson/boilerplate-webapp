/**
 * Confere a imagem de produção já no ar (docker-compose.yaml + docker-compose.app.yaml), como ela é vista
 * atrás de um proxy HTTPS. Guia: docs/operators/docker.md
 *
 * Uso:
 *   npm run smoke:image
 */
import { spawnSync } from 'node:child_process'
import http from 'node:http'

const COMPOSE = ['compose', '-f', 'docker-compose.yaml', '-f', 'docker-compose.app.yaml']
const ATTACKER = 'https://evil.example.com'
const TIMEOUT_MS = 15_000

function compose(...args) {
	return spawnSync('docker', [...COMPOSE, ...args], { encoding: 'utf8' })
}

/** Porta que o compose publicou (`SERVER_PORT` do `.env`), para nunca testar outro processo que esteja na 3000. */
function publishedPort() {
	const { stdout } = compose('port', 'app', '3000')
	const port = Number(stdout?.trim().split(':').pop())
	if (!port) {
		console.error('FALHA: o container do app não está no ar. Guia: docs/operators/docker.md')
		process.exit(1)
	}
	return port
}

const port = publishedPort()
const publicOrigin = new URL(compose('exec', '-T', 'app', 'printenv', 'APP_BASE_URL').stdout.trim())
const proxyHeaders = {
	Host: publicOrigin.host,
	'X-Forwarded-Host': publicOrigin.host,
	'X-Forwarded-Proto': publicOrigin.protocol.replace(':', ''),
	'X-Forwarded-For': '203.0.113.10',
}

/** `node:http` em vez de `fetch`, que não deixa trocar o cabeçalho `Host`. */
function send(path, { method = 'GET', headers = {}, body } = {}) {
	return new Promise((resolve, reject) => {
		const options = { host: '127.0.0.1', port, path, method, timeout: TIMEOUT_MS }
		const request = http.request({ ...options, headers: { ...proxyHeaders, ...headers } }, (response) => {
			response.resume()
			response.on('end', () => resolve({ status: response.statusCode, location: response.headers.location }))
			response.on('error', reject)
		})
		request.on('timeout', () => request.destroy(new Error(`sem resposta em ${TIMEOUT_MS} ms`)))
		request.on('error', reject)
		request.end(body)
	})
}

async function expectStatus(path, expected) {
	const { status } = await send(path)
	if (status !== expected) throw new Error(`esperava ${expected}, veio ${status}`)
}

/** Credencial que não existe: 401 quer dizer que a origem foi aceita e o banco respondeu. */
async function expectLogin(headers, expected) {
	const { status } = await send('/api/v1/auth/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', ...headers },
		body: JSON.stringify({ identifier: 'smoke@example.com', password: 'Senha-errada-123' }),
	})
	if (status !== expected) throw new Error(`esperava ${expected}, veio ${status}`)
}

/** O navegador não pode ser mandado para o endereço interno do container (0.0.0.0:3000, localhost). */
async function expectPublicRedirect(path) {
	const { status, location } = await send(path)
	if (!location || status < 300 || status > 399) throw new Error(`esperava redirecionamento, veio ${status}`)
	const target = new URL(location, publicOrigin)
	if (target.origin !== publicOrigin.origin) throw new Error(`redireciona para ${target.origin}`)
}

/** Um script de operador dentro do container prova a imagem inteira: `scripts/`, client Prisma e conexão com o Mongo. */
function expectOperatorScript() {
	const result = compose('exec', '-T', 'app', 'npm', 'run', 'cron', '--', 'retention-purge', '--dry-run')
	if (result.error) throw result.error
	if (result.status !== 0) throw new Error(`saiu com ${result.status}\n${result.stdout}${result.stderr}`)
}

const checks = [
	['GET /api/ping responde 200', () => expectStatus('/api/ping', 200)],
	['GET /pt responde 200', () => expectStatus('/pt', 200)],
	['GET /pt/login responde 200', () => expectStatus('/pt/login', 200)],
	['GET / redireciona para o endereço público', () => expectPublicRedirect('/')],
	['login da origem pública passa da checagem de origem', () => expectLogin({ Origin: publicOrigin.origin }, 401)],
	['login de outra origem recebe 403', () => expectLogin({ Origin: ATTACKER }, 403)],
	[
		'X-Forwarded-Host forjado não libera outra origem',
		() => expectLogin({ Origin: ATTACKER, 'X-Forwarded-Host': new URL(ATTACKER).host }, 403),
	],
	['script de operador lê o banco', expectOperatorScript],
]

for (const [name, check] of checks) {
	try {
		await check()
		console.log(`OK: ${name}`)
	} catch (error) {
		console.error(`FALHA: ${name}: ${error.message}`)
		process.exitCode = 1
	}
}
