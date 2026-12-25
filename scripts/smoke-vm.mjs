/**
 * Ensaia o deploy na VM (docs/operators/vm.md) com uma imagem já construída: registro local, pasta vazia e só os
 * comandos do `app.sh`. Cria o projeto `smoke-vm` no Docker e apaga tudo no fim.
 *
 * Uso:
 *   npm run smoke:vm -- app:ci
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [source] = process.argv.slice(2)
if (!source) {
	console.error('Uso: npm run smoke:vm -- <imagem local>, por exemplo app:ci')
	process.exit(1)
}

const REGISTRY = 'smoke-vm-registry'
const PORT = 31987
const APP_PORT = 31988
const dir = mkdtempSync(join(tmpdir(), 'smoke-vm-'))

/** O CI e o terminal podem ter variáveis do compose, que venceriam o `.env` e levariam a limpeza a outro projeto. */
const env = Object.fromEntries(
	Object.entries(process.env).filter(([name]) => !/^(APP|COMPOSE|MONGO)_|^SERVER_PORT$/.test(name))
)

const docker = (args, options) => execFileSync('docker', args, { encoding: 'utf8', cwd: dir, env, ...options }).trim()

/** Roda o `app.sh` e confere se ele deu certo ou, com `fails`, se recusou. Devolve o que ele escreveu. */
function app(args, { fails = false } = {}) {
	const result = spawnSync('./app.sh', args, { cwd: dir, encoding: 'utf8', env })
	const output = `${result.stdout}${result.stderr}`
	if ((result.status !== 0) !== fails)
		throw new Error(`./app.sh ${args.join(' ')} saiu com ${result.status}\n${output}`)
	return output
}

function expect(actual, expected, what) {
	if (actual !== expected) throw new Error(`${what}: esperava "${expected}", veio "${actual}"`)
}

/** Publica uma variação da imagem como a versão `tag` e como `latest`. */
function publish(image, tag, instructions = '') {
	docker(['build', '-q', '-t', `${image}:${tag}`, '-t', `${image}:latest`, '-'], {
		input: `FROM ${source}\nLABEL org.opencontainers.image.revision=${tag}\n${instructions}\n`,
	})
	docker(['push', '-q', `${image}:${tag}`])
	docker(['push', '-q', `${image}:latest`])
	// A VM só pode ter o que ela mesma baixou.
	docker(['image', 'rm', `${image}:${tag}`, `${image}:latest`])
}

const runningVersion = () =>
	docker(['compose', 'ps', 'app', '--format', '{{.Image}} {{.Health}}']).replace(/^.*:(\S+)/, '$1')

function mongo(script) {
	const command = `mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin smoke-vm --eval '${script}'`
	return docker(['compose', 'exec', '-T', 'mongo1', 'bash', '-c', command])
}

/**
 * Visitantes durante a troca. Cada pedido abre a própria conexão, como o nginx da máquina. Os lentos levam 4 s para
 * mandar o corpo: sempre há alguns no meio da troca, e o container antigo precisa terminá-los.
 */
const VISITORS = `
	const { request } = require('node:http')
	const count = { ok: 0, slow: 0, lost: 0 }
	let stop = false
	process.stdin.on('data', () => { stop = true })
	const ask = (options, isGood, kind, send) => new Promise((done) => {
		const finish = (good) => { good ? count[kind]++ : count.lost++; done() }
		const visit = request({ port: ${APP_PORT}, agent: false, timeout: 15000, ...options }, (response) => {
			response.resume()
			response.on('close', () => finish(response.complete && isGood(response.statusCode)))
		})
		visit.on('error', () => finish(false)).on('timeout', () => visit.destroy(new Error('timeout')))
		send(visit)
	})
	const quick = () => ask({ path: '/api/ping' }, (status) => status === 200, 'ok', (visit) => visit.end())
	const slow = () => ask({
		path: '/api/v1/auth/login', method: 'POST',
		headers: {
			'Content-Type': 'application/json', Origin: 'https://app.example.com',
			'X-Forwarded-For': Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 200)).join('.'),
		},
	}, (status) => status < 500, 'slow', (visit) => {
		visit.write('{')
		setTimeout(() => visit.end('}'), 4000)
	})
	const loop = async (visit) => { while (!stop) await visit() }
	Promise.all([...Array(8).fill(quick), ...Array(4).fill(slow)].map(loop)).then(() => {
		console.log(JSON.stringify(count))
		process.exit()
	})
`

/** Quantos pedidos se perderam enquanto `run` acontecia. Em outro processo, porque os comandos daqui seguram este. */
async function lostRequests(run) {
	const visitors = spawn(process.execPath, ['-e', VISITORS], { stdio: ['pipe', 'pipe', 'inherit'] })
	let output = ''
	visitors.stdout.on('data', (chunk) => (output += chunk))
	const closed = new Promise((resolve) => visitors.on('close', resolve))
	try {
		run()
	} finally {
		visitors.stdin.write('stop')
		await closed
	}
	const { ok, slow, lost } = JSON.parse(output)
	if (ok < 100 || slow < 4) throw new Error(`o ensaio fez poucos pedidos (${output.trim()}): não prova nada`)
	return lost
}

async function rehearse() {
	docker(['run', '-d', '--name', REGISTRY, '-p', `127.0.0.1:${PORT}:5000`, 'registry:2'])
	const image = `localhost:${PORT}/smoke/smoke-vm`

	step('a VM recebe os arquivos da própria imagem', () => {
		publish(image, 'v1')
		execFileSync(
			'bash',
			['-c', `docker run --rm --pull=always -q ${image}:latest tar -cC deploy/vm . | tar -x --no-same-owner`],
			{ cwd: dir, env }
		)
	})
	step('prepare cria o .env, e update cobra o que falta', () => {
		app(['prepare', image])
		const refusal = app(['update'], { fails: true })
		for (const name of ['APP_BASE_URL', 'SPACES_BUCKET', 'BREVO_API_KEY'])
			if (!refusal.includes(name)) throw new Error(`não cobrou ${name}`)
		appendFileSync(
			join(dir, '.env'),
			[
				'APP_BASE_URL=https://app.example.com',
				'SPACES_BUCKET=smoke',
				'SPACES_ACCESS_KEY_ID=smoke',
				'SPACES_SECRET_ACCESS_KEY=smoke',
				'EMAIL_FROM=smoke@example.com',
				'BREVO_API_KEY=smoke',
				`SERVER_PORT=${APP_PORT}`,
				'',
			].join('\n')
		)
	})
	step('update sobe a versão mais nova, com os índices', () => {
		app(['update'])
		expect(runningVersion(), 'v1 healthy', 'versão no ar')
		expect(mongo('db.User.getIndexes().length > 1'), 'true', 'índices de User')
	})
	step('o banco não tem porta na máquina', () => {
		const container = docker(['compose', 'ps', '-q', 'mongo1'])
		expect(
			docker(['inspect', '-f', '{{len .HostConfig.PortBindings}}', container]),
			'0',
			'portas publicadas do banco'
		)
	})
	step('rollback volta para a versão anterior', () => {
		publish(image, 'v2')
		app(['update'])
		expect(runningVersion(), 'v2 healthy', 'depois do update')
		app(['rollback'])
		expect(runningVersion(), 'v1 healthy', 'depois do rollback')
	})
	step('versão que não sobe é trocada de volta sozinha', () => {
		publish(image, 'v3', 'CMD ["false"]')
		app(['update'], { fails: true })
		expect(runningVersion(), 'v1 healthy', 'depois da falha')
	})
	step('blue-green: sem os arquivos dele, ligar é recusado e nada muda', () => {
		renameSync(join(dir, 'compose.blue-green.yaml'), join(dir, 'guardado.yaml'))
		app(['blue-green', 'on'], { fails: true })
		renameSync(join(dir, 'guardado.yaml'), join(dir, 'compose.blue-green.yaml'))
		expect(runningVersion(), 'v1 healthy', 'depois da recusa')
	})
	step('blue-green: se o nginx não sobe, o app continua no ar', () => {
		const file = join(dir, 'proxy/app.conf')
		const good = readFileSync(file, 'utf8')
		writeFileSync(file, 'errado;')
		app(['blue-green', 'on'], { fails: true })
		writeFileSync(file, good)
		expect(runningVersion(), 'v1 healthy', 'depois da falha')
		docker(['compose', 'exec', '-T', 'app', 'true'])
		execFileSync('curl', ['-fsS', '-o', '/dev/null', `http://127.0.0.1:${APP_PORT}/api/ping`])
	})
	await step('blue-green: atualizar e voltar não perdem nenhum pedido', async () => {
		app(['blue-green', 'on'])
		expect(runningVersion(), 'v1 healthy', 'depois de ligar')
		publish(image, 'v4')
		expect(await lostRequests(() => app(['update'])), 0, 'pedidos perdidos no update')
		expect(runningVersion(), 'v4 healthy', 'depois do update')
		expect(await lostRequests(() => app(['rollback'])), 0, 'pedidos perdidos no rollback')
		expect(runningVersion(), 'v1 healthy', 'depois do rollback')
	})
	await step('blue-green: versão que não sobe não chega a quem visita', async () => {
		publish(image, 'v5', 'CMD ["false"]')
		expect(await lostRequests(() => app(['update'], { fails: true })), 0, 'pedidos perdidos na falha')
		expect(runningVersion(), 'v1 healthy', 'depois da falha')
	})
	step('restore traz de volta o que o backup guardou', () => {
		mongo('db.Smoke.insertOne({ from: "backup" })')
		app(['backup'])
		const [file] = readdirSync(join(dir, 'backups'))
		mongo('db.Smoke.updateOne({}, { $set: { from: "depois" } })')
		app(['restore', `backups/${file}`])
		expect(mongo('db.Smoke.findOne().from'), 'depois', 'sem --confirm')
		app(['restore', `backups/${file}`, '--confirm=smoke-vm'])
		expect(mongo('db.Smoke.findOne().from'), 'backup', 'com --confirm')
		app(['update', 'v1'])
		expect(runningVersion(), 'v1 healthy', 'depois da restauração')
	})
	await step('blue-green: troca interrompida antes de o nginx ler o arquivo se resolve na seguinte', async () => {
		docker(['compose', 'up', '-d', '--no-deps', '--no-recreate', '--scale', 'app=2', 'app'])
		const names = docker(['compose', 'ps', 'app', '--format', '{{.Name}}']).split('\n')
		const file = join(dir, 'proxy/slot.conf')
		const slot = readFileSync(file, 'utf8')
		const active = slot.match(/default (\S+);/)[1]
		docker(['compose', 'up', '-d', '--no-deps', '--no-recreate', '--wait', '--scale', 'app=2', 'app'])
		writeFileSync(
			file,
			slot.replace(
				active,
				names.find((name) => name !== active)
			)
		)
		expect(await lostRequests(() => app(['update', 'v1'])), 0, 'pedidos perdidos na troca seguinte')
		expect(runningVersion(), 'v1 healthy', 'depois da troca seguinte')
	})
	step('blue-green off volta ao container único', () => {
		app(['blue-green', 'off'])
		expect(runningVersion(), 'v1 healthy', 'depois de desligar')
		expect(docker(['compose', 'ps', '-a', '--services']).includes('proxy'), false, 'proxy ainda existe')
	})
	step('restore funciona numa VM nova, antes do primeiro update', () => {
		docker(['compose', 'down', '-v', '--timeout', '1'])
		const envFile = join(dir, '.env')
		writeFileSync(envFile, readFileSync(envFile, 'utf8').replace(/^APP_(PREVIOUS_)?TAG=.*\n/gm, ''))
		const [file] = readdirSync(join(dir, 'backups')).filter((name) => name.startsWith('smoke-vm-'))
		app(['restore', `backups/${file}`, '--confirm=smoke-vm'])
		app(['update', 'v1'])
		expect(mongo('db.Smoke.findOne().from'), 'backup', 'na VM nova')
	})
}

function step(name, run) {
	const done = () => console.log(`OK: ${name}`)
	const result = run()
	return result instanceof Promise ? result.then(done) : done()
}

function cleanUp() {
	const options = { cwd: dir, stdio: 'ignore', env: { ...env, APP_TAG: 'none' } }
	spawnSync('docker', ['compose', 'down', '-v', '--timeout', '1'], options)
	spawnSync('docker', ['rm', '-fv', REGISTRY], options)
	const image = `localhost:${PORT}/smoke/smoke-vm`
	const tags = docker(['image', 'ls', image, '--format', '{{.Repository}}:{{.Tag}}']).split('\n').filter(Boolean)
	if (tags.length > 0) spawnSync('docker', ['image', 'rm', '-f', ...tags], options)
	rmSync(dir, { recursive: true, force: true })
}

try {
	await rehearse()
} catch (error) {
	console.error(`FALHA: ${error.message}`)
	process.exitCode = 1
} finally {
	cleanUp()
}
