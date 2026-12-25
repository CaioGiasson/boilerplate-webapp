/**
 * Ensaia o deploy na VM (docs/operators/vm.md) com uma imagem já construída: registro local, pasta vazia e só os
 * comandos do `app.sh`. Cria o projeto `smoke-vm` no Docker e apaga tudo no fim.
 *
 * Uso:
 *   npm run smoke:vm -- app:ci
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [source] = process.argv.slice(2)
if (!source) {
	console.error('Uso: npm run smoke:vm -- <imagem local>, por exemplo app:ci')
	process.exit(1)
}

const REGISTRY = 'smoke-vm-registry'
const PORT = 31987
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

function rehearse() {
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
				'SERVER_PORT=31988',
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
	run()
	console.log(`OK: ${name}`)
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
	rehearse()
} catch (error) {
	console.error(`FALHA: ${error.message}`)
	process.exitCode = 1
} finally {
	cleanUp()
}
