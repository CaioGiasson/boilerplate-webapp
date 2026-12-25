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
const PUBLIC_HOST = 'app.example.com'
const PROXY_HEADERS = {
	Host: PUBLIC_HOST,
	'X-Forwarded-Host': PUBLIC_HOST,
	'X-Forwarded-Proto': 'https',
	'X-Forwarded-For': '203.0.113.10',
}
const TIMEOUT_MS = 15_000

/** Porta que o compose publicou (`SERVER_PORT` do `.env`), para nunca testar outro processo que esteja na 3000. */
function publishedPort() {
	const { stdout } = spawnSync('docker', [...COMPOSE, 'port', 'app', '3000'], { encoding: 'utf8' })
	const port = Number(stdout?.trim().split(':').pop())
	if (!port) {
		console.error('FALHA: o container do app não está no ar. Guia: docs/operators/docker.md')
		process.exit(1)
	}
	return port
}

const port = publishedPort()

/** `node:http` em vez de `fetch`, que não deixa trocar o cabeçalho `Host`. */
function get(path) {
	return new Promise((resolve, reject) => {
		const request = http.get(
			{ host: '127.0.0.1', port, path, headers: PROXY_HEADERS, timeout: TIMEOUT_MS },
			(response) => {
				response.resume()
				response.on('end', () => resolve({ status: response.statusCode, location: response.headers.location }))
				response.on('error', reject)
			}
		)
		request.on('timeout', () => request.destroy(new Error(`sem resposta em ${TIMEOUT_MS} ms`)))
		request.on('error', reject)
	})
}

async function expectStatus(path, expected) {
	const { status } = await get(path)
	if (status !== expected) throw new Error(`esperava ${expected}, veio ${status}`)
}

/** O navegador não pode ser mandado para o endereço interno do container (0.0.0.0:3000, localhost). */
async function expectPublicRedirect(path) {
	const { status, location } = await get(path)
	if (!location || status < 300 || status > 399) throw new Error(`esperava redirecionamento, veio ${status}`)
	const target = new URL(location, `https://${PUBLIC_HOST}`)
	if (target.origin !== `https://${PUBLIC_HOST}`) throw new Error(`redireciona para ${target.origin}`)
}

/** Um script de operador dentro do container prova a imagem inteira: `scripts/`, client Prisma e conexão com o Mongo. */
function expectOperatorScript() {
	const command = ['npm', 'run', 'cron', '--', 'retention-purge', '--dry-run']
	const result = spawnSync('docker', [...COMPOSE, 'exec', '-T', 'app', ...command], { encoding: 'utf8' })
	if (result.error) throw result.error
	if (result.status !== 0) throw new Error(`saiu com ${result.status}\n${result.stdout}${result.stderr}`)
}

const checks = [
	['GET /api/ping responde 200', () => expectStatus('/api/ping', 200)],
	['GET /pt responde 200', () => expectStatus('/pt', 200)],
	['GET /pt/login responde 200', () => expectStatus('/pt/login', 200)],
	['GET / redireciona para o endereço público', () => expectPublicRedirect('/')],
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
