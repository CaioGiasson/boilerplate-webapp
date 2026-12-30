/**
 * Ensaia o deploy na VM (docs/operators/vm.md) com uma imagem já construída: pasta vazia, registro local, nginx e
 * armazenamento falsos em container, e só os comandos do `app.sh`, com visitas o tempo todo. Não toca no nginx nem no
 * systemd da máquina. Cria o projeto `smoke-vm` no Docker e apaga tudo no fim.
 *
 * Uso:
 *   npm run smoke:vm -- app:ci
 *   npm run smoke:vm -- --clean   só apaga o que um ensaio interrompido deixou
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
	appendFileSync,
	chmodSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	rmSync,
	writeFileSync,
} from 'node:fs'
import { Agent, get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [source] = process.argv.slice(2)
if (!source) {
	console.error('Uso: npm run smoke:vm -- <imagem local>, por exemplo app:ci, ou --clean')
	process.exit(1)
}

const REGISTRY = 'smoke-vm-registry'
const PROXY = 'smoke-vm-nginx'
const REGISTRY_PORT = 31987
const SITE_PORT = 31988
const STORAGE_PORT = 31989
const SLOT_A_PORT = 31990
const SITE = `http://127.0.0.1:${SITE_PORT}`
const IMAGE = `localhost:${REGISTRY_PORT}/smoke/smoke-vm`
const dir = mkdtempSync(join(tmpdir(), 'smoke-vm-'))
/** A pasta do app fica separada das peças falsas: nela só pode haver o que o `app.sh` põe. */
const vm = join(dir, 'vm')
const fake = join(dir, 'fake')

const env = {
	...process.env,
	PATH: `${join(fake, 'bin')}:${process.env.PATH}`,
	NGINX_DIR: join(fake, 'nginx'),
	// Com a barra no fim, um engano comum em APP_BASE_URL.
	DEPLOY_PUBLIC_URL: `${SITE}/`,
}
// No compose, variável do terminal vence o .env da pasta.
for (const name of [
	'COMPOSE_FILE',
	'APP_IMAGE',
	'COMPOSE_PROJECT_NAME',
	'COMPOSE_PROFILES',
	'SERVER_PORT',
	'SLOT_B_PORT',
])
	delete env[name]

const docker = (args, options) =>
	execFileSync('docker', args, { encoding: 'utf8', cwd: vm, env, stdio: ['pipe', 'pipe', 'pipe'], ...options }).trim()

/** Roda o `app.sh` e confere se ele deu certo ou, com `fails`, se recusou pelo motivo esperado. Devolve o que escreveu. */
function app(args, { fails, extraEnv = {} } = {}) {
	const result = spawnSync('./app.sh', args, { cwd: vm, encoding: 'utf8', env: { ...env, ...extraEnv } })
	const output = `${result.stdout}${result.stderr}`
	if ((result.status !== 0) !== Boolean(fails))
		throw new Error(`./app.sh ${args.join(' ')} saiu com ${result.status}\n${output}`)
	if (fails && !fails.test(output)) throw new Error(`./app.sh ${args.join(' ')} falhou por outro motivo\n${output}`)
	return output
}

function expect(actual, expected, what) {
	if (actual !== expected) throw new Error(`${what}: esperava "${expected}", veio "${actual}"`)
}

/** Publica uma variação da imagem como a release `tag` e como `latest`. O commit dela é o próprio nome. */
function publish(tag, instructions = '') {
	writeFileSync(
		join(fake, 'tls/Dockerfile'),
		[
			`FROM ${source}`,
			'COPY cert.pem /tls/cert.pem',
			'ENV NODE_EXTRA_CA_CERTS=/tls/cert.pem',
			`ENV APP_COMMIT=${tag}`,
			`LABEL org.opencontainers.image.revision=${tag}`,
			instructions,
			'',
		].join('\n')
	)
	docker(['build', '-q', '-t', `${IMAGE}:${tag}`, '-t', `${IMAGE}:latest`, join(fake, 'tls')])
	docker(['push', '-q', `${IMAGE}:${tag}`])
	docker(['push', '-q', `${IMAGE}:latest`])
	// A VM só pode ter o que ela mesma baixou.
	docker(['image', 'rm', `${IMAGE}:${tag}`, `${IMAGE}:latest`])
}

/** Commit que o endereço público informa. */
const live = () => JSON.parse(execFileSync('curl', ['-fsS', `${SITE}/api/ready`], { encoding: 'utf8' })).data.commit

function mongo(script) {
	const command = `mongosh --quiet -u "$MONGO_INITDB_ROOT_USERNAME" --password="$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin smoke-vm --eval '${script}'`
	return docker(['compose', 'exec', '-T', 'mongo1', 'bash', '-c', command])
}

/**
 * Visitantes durante a troca. Cada pedido abre a própria conexão. Os lentos levam 6 s para mandar o corpo: sempre há
 * alguns no meio da troca, e o slot antigo precisa terminá-los.
 */
const VISITORS = `
	const { request } = require('node:http')
	const count = { ok: 0, slow: 0, lost: 0 }
	const versions = new Set()
	let stop = false
	// Fim da entrada: o ensaio morreu, e os visitantes não podem ficar rodando sozinhos.
	process.stdin.on('data', () => { stop = true }).on('end', () => { stop = true })
	const ask = (options, isGood, kind, send) => new Promise((done) => {
		let text = ''
		const finish = (good) => {
			good ? count[kind]++ : count.lost++
			if (good && options.path === '/api/ready') versions.add(JSON.parse(text).data.commit)
			setTimeout(done, 20)
		}
		const visit = request({ host: '127.0.0.1', port: ${SITE_PORT}, agent: false, timeout: 20000, ...options }, (response) => {
			response.on('data', (chunk) => (text += chunk))
			response.on('close', () => finish(response.complete && isGood(response.statusCode)))
		})
		visit.on('error', () => finish(false)).on('timeout', () => visit.destroy(new Error('timeout')))
		send(visit)
	})
	const get = (path) => () => ask({ path }, (status) => status === 200, 'ok', (visit) => visit.end())
	const slow = () => ask({
		path: '/api/v1/auth/login', method: 'POST',
		headers: { 'Content-Type': 'application/json', Origin: 'https://app.example.com' },
	}, (status) => status < 500, 'slow', (visit) => {
		visit.write('{')
		setTimeout(() => visit.end('}'), 6000)
	})
	const loop = async (visit) => { while (!stop) await visit() }
	Promise.all([get('/pt'), get('/api/ready'), get('/api/ready'), slow, slow, slow].map(loop)).then(() => {
		console.log(JSON.stringify({ ...count, versions: [...versions].sort() }))
		process.exit()
	})
`

/** Nenhum pedido pode se perder enquanto `run` acontece, e só estas versões podem ter atendido. */
async function withVisitors(versions, run) {
	// Em outro processo, porque os comandos daqui seguram este.
	const visitors = spawn(process.execPath, ['-e', VISITORS], { stdio: ['pipe', 'pipe', 'inherit'] })
	let output = ''
	visitors.stdout.on('data', (chunk) => (output += chunk))
	const closed = new Promise((resolve) => visitors.on('close', resolve))
	await new Promise((resolve) => setTimeout(resolve, 1500))
	try {
		run()
	} finally {
		visitors.stdin.write('stop')
		await closed
	}
	const { ok, slow, lost, versions: seen } = JSON.parse(output)
	if (ok < 50 || slow < 3) throw new Error(`o ensaio fez poucos pedidos (${output.trim()}): não prova nada`)
	expect(lost, 0, 'pedidos perdidos')
	expect(seen.join(), [...versions].sort().join(), 'versões que atenderam')
}

/** O nginx guarda conexões ociosas por 60 s: se o app as fechar antes, um envio que caia numa delas dá 502. */
async function expectIdleConnectionKept(port) {
	const agent = new Agent({ keepAlive: true, maxSockets: 1 })
	const ping = () =>
		new Promise((resolve, reject) => {
			const request = get({ host: '127.0.0.1', port, path: '/api/ping', agent }, (response) => {
				response.resume()
				response.on('end', () => resolve(response.headers['keep-alive']))
			})
			request.on('error', reject)
		})
	const seconds = Number((await ping())?.match(/timeout=(\d+)/)?.[1])
	agent.destroy()
	if (!(seconds > 60)) throw new Error(`o app fecha a conexão ociosa em ${seconds} s, antes do nginx (60 s)`)
}

/** Código com que o armazenamento falso responde. O nginx só lê o arquivo ao recarregar. */
const setStorage = (status) => writeFileSync(join(fake, 'nginx/storage.conf'), `return ${status};\n`)

function buildFakeMachine() {
	const hostIp = docker(['network', 'inspect', 'bridge', '-f', '{{ (index .IPAM.Config 0).Gateway }}'])
	for (const path of ['bin', 'tls', 'nginx/sites-enabled', 'nginx/conf.d', 'nginx/upstreams'])
		mkdirSync(join(fake, path), { recursive: true })
	const nginxDir = join(fake, 'nginx')

	// O app só fala com o armazenamento por https: o certificado falso entra em uma cópia de cada imagem.
	execFileSync(
		'openssl',
		[
			...'req -x509 -newkey rsa:2048 -nodes -days 2'.split(' '),
			...['-subj', `/CN=${hostIp}`, '-addext', `subjectAltName=IP:${hostIp}`],
			...['-keyout', join(fake, 'tls/key.pem'), '-out', join(fake, 'tls/cert.pem')],
		],
		{ stdio: 'ignore' }
	)
	writeFileSync(join(fake, 'tls/.dockerignore'), 'key.pem\n')
	writeFileSync(
		join(nginxDir, 'nginx.conf'),
		`events {}
http {
	access_log off;
	include ${nginxDir}/sites-enabled/*;
	server {
		listen ${STORAGE_PORT} ssl;
		ssl_certificate ${fake}/tls/cert.pem;
		ssl_certificate_key ${fake}/tls/key.pem;
		include ${nginxDir}/storage.conf;
	}
}
`
	)
	setStorage(200)
	// Um site como o de quem já estava no ar, direto na porta do app: quem o converte é o setup-proxy.
	writeFileSync(
		join(nginxDir, 'sites-enabled/smoke-vm'),
		`server {
	listen 127.0.0.1:${SITE_PORT};
	location / {
		proxy_pass http://127.0.0.1:${SLOT_A_PORT};
		proxy_http_version 1.1;
		proxy_set_header Connection "";
		proxy_set_header Host $host;
		proxy_set_header X-Forwarded-For $remote_addr;
	}
}
`
	)
	docker([
		...['run', '-d', '--name', PROXY, '--network', 'host', '-v', `${fake}:${fake}`, 'nginx:1.28'],
		...['nginx', '-c', join(nginxDir, 'nginx.conf'), '-g', 'daemon off;'],
	])

	// No lugar dos comandos da VM.
	const commands = {
		nginx: `exec docker exec ${PROXY} nginx -c ${nginxDir}/nginx.conf "$@"`,
		systemctl: '[ "$1" = reload ] && exec nginx -s reload\nexit 1',
		sudo: 'exec "$@"',
	}
	for (const [name, script] of Object.entries(commands)) {
		writeFileSync(join(fake, 'bin', name), `#!/bin/sh\n${script}\n`)
		chmodSync(join(fake, 'bin', name), 0o755)
	}
	return hostIp
}

/** Passo de migração que renomeia um campo, e por isso exige o app parado. */
const BREAKING_MIGRATION = `RUN sed -i "s|^const BREAKING_STEPS = .*|const BREAKING_STEPS = [async ({ runCommand, dryRun, log }) => { const { n } = await runCommand({ count: 'Smoke', query: { from: { \\$exists: true } } }); if (n === 0) return; log('renomeia Smoke.from'); if (!dryRun) await runCommand({ update: 'Smoke', updates: [{ q: {}, u: { \\$rename: { from: 'origin' } }, multi: true }] }) }]|" scripts/lib/dbMigration.cjs`

async function rehearse() {
	const hostIp = buildFakeMachine()

	step('a VM recebe os arquivos da própria imagem', () => {
		publish('v1')
		execFileSync(
			'bash',
			['-c', `docker run --rm --pull=always -q ${IMAGE}:latest tar -cC deploy/vm . | tar -x --no-same-owner`],
			{ cwd: vm, env, stdio: ['ignore', 'inherit', 'pipe'] }
		)
	})
	step('prepare cria o .env, e update cobra o que falta', () => {
		app(['prepare', IMAGE])
		const refusal = app(['update'], { fails: /preencha no \.env/ })
		for (const name of ['APP_BASE_URL', 'SPACES_BUCKET', 'BREVO_API_KEY'])
			if (!refusal.includes(name)) throw new Error(`não cobrou ${name}`)
		// Chave repetida no .env: vale a última.
		appendFileSync(
			join(vm, '.env'),
			[
				'APP_BASE_URL=https://app.example.com',
				`SPACES_ENDPOINT=${hostIp}:${STORAGE_PORT}`,
				'SPACES_BUCKET=smoke',
				'SPACES_ACCESS_KEY_ID=smoke',
				'SPACES_SECRET_ACCESS_KEY=smoke',
				'EMAIL_FROM=smoke@example.com',
				'BREVO_API_KEY=smoke',
				// A senha sorteada começa com hífen uma vez em 64. Aqui, sempre: nenhum comando pode lê-la como opção.
				'MONGO_ROOT_PASSWORD=-smoke-password',
				`SERVER_PORT=${SLOT_A_PORT}`,
				`SLOT_B_PORT=${SLOT_A_PORT + 1}`,
				'',
			].join('\n')
		)
	})
	step('compose app alcança o app de antes dos slots', () => {
		const labels = ['project=smoke-vm', 'service=app', 'oneoff=False'].flatMap((label) => [
			'--label',
			`com.docker.compose.${label}`,
		])
		const old = docker(['run', '-d', '--init', ...labels, `${IMAGE}:latest`, 'sleep', '300'])
		expect(app(['compose', 'exec', '-T', 'app', 'echo', 'aqui']).trim(), 'aqui', 'exec')
		app(['compose', 'stop', 'app'])
		expect(docker(['inspect', '-f', '{{.State.Running}}', old]), 'false', 'rodando depois do stop')
		docker(['rm', '-f', old])
	})
	step('o primeiro update sobe a versão, com os índices', () => {
		app(['update'])
		expect(live(), 'v1', 'no ar')
		expect(mongo('db.User.getIndexes().length > 1'), 'true', 'índices de User')
	})
	await step('o app guarda a conexão ociosa por mais tempo que o nginx', () => expectIdleConnectionKept(SLOT_A_PORT))
	step('o banco não tem porta na máquina', () => {
		const container = docker(['compose', 'ps', '-q', 'mongo1'])
		expect(
			docker(['inspect', '-f', '{{len .HostConfig.PortBindings}}', container]),
			'0',
			'portas publicadas do banco'
		)
	})
	await step(
		'update recusa trocar antes de o nginx saber, e setup-proxy converte o site sem interromper',
		async () => {
			publish('v2')
			app(['update'], { fails: /setup-proxy/ })
			await withVisitors(['v1'], () => app(['setup-proxy']))
			expect(live(), 'v1', 'no ar')
		}
	)
	await step('update e rollback não perdem nenhum pedido', async () => {
		await withVisitors(['v1', 'v2'], () => app(['update']))
		expect(live(), 'v2', 'depois do update')
		await withVisitors(['v1', 'v2'], () => app(['rollback']))
		expect(live(), 'v1', 'depois do rollback')
		app(['rollback', '2'])
		expect(live(), 'v2', 'depois do rollback pelo número')
	})
	await step('versão que cai ou que não é a esperada não recebe visitas', async () => {
		publish('v3', 'CMD ["false"]')
		await withVisitors(['v2'], () => app(['update'], { fails: /caiu ao iniciar/ }))
		publish('v4', 'ENV APP_COMMIT=outra')
		await withVisitors(['v2'], () => app(['update'], { fails: /o esperado era/ }))
	})
	await step('se o endereço público não mostra a versão nova, as visitas voltam', async () => {
		publish('v5')
		await withVisitors(['v2', 'v5'], () =>
			app(['update'], { fails: /Devolvendo as visitas/, extraEnv: { DEPLOY_PUBLIC_URL: 'http://127.0.0.1:1' } })
		)
		expect(live(), 'v2', 'no ar')
	})
	step('sem memória para o segundo app, nada muda', () => {
		app(['update'], { fails: /memória/, extraEnv: { DEPLOY_MIN_FREE_MB: '99999999' } })
		expect(live(), 'v2', 'no ar')
	})
	step('a atualização automática instala cada versão uma vez só, e não desfaz o rollback', () => {
		const idle = (why) => expect(app(['auto-update', 'run']), '', `o timer deveria ficar quieto (${why})`)
		idle('a v5 já foi recusada')
		publish('v6')
		app(['auto-update', 'pause'])
		idle('pausado')
		app(['auto-update', 'resume'])
		app(['auto-update', 'run'], { fails: /memória/, extraEnv: { DEPLOY_MIN_FREE_MB: '99999999' } })
		app(['auto-update', 'run'])
		expect(live(), 'v6', 'depois do timer')
		app(['rollback'])
		idle('versão retirada')
		expect(live(), 'v2', 'depois do rollback')
		publish('v7', 'CMD ["false"]')
		app(['auto-update', 'run'], { fails: /caiu ao iniciar/ })
		idle('versão quebrada')
		if (!app(['auto-update', 'status']).includes('FALHOU com v7')) throw new Error('o status não mostra a falha')
	})
	step('armazenamento fora do ar não gasta a tentativa do timer nem impede o rollback', () => {
		const reload = () => execFileSync('nginx', ['-s', 'reload'], { env, stdio: 'ignore' })
		publish('v11')
		setStorage(500)
		reload()
		app(['auto-update', 'run'], { fails: /dependência está fora do ar: ✗ spaces/ })
		app(['update'], { fails: /teste de dependências: spaces/ })
		if (!app(['rollback', 'v6']).includes('AVISO: o armazenamento')) throw new Error('o rollback não avisou')
		expect(live(), 'v6', 'depois do rollback')
		publish('v12')
		app(['auto-update', 'run'], { fails: /dependência está fora do ar/ })
		setStorage(200)
		reload()
		app(['auto-update', 'run'])
		expect(live(), 'v12', 'com o armazenamento de volta')
		app(['rollback', 'v2'])
	})
	step('variável obrigatória nova recusa a versão, e o resto continua funcionando', () => {
		publish('v10', `USER root\nRUN sed -i 's/^REQUIRED=(/&NOVA_CHAVE /' deploy/vm/project.sh\nUSER node`)
		app(['auto-update', 'run'], { fails: /preencha no \.env:\s+NOVA_CHAVE/ })
		expect(live(), 'v2', 'no ar')
		app(['backup', 'backups/variavel-nova.archive.gz'])
		if (!app(['status']).includes('FALHOU com v10')) throw new Error('o status não mostra a falha')
		app(['rollback', 'v6'])
		app(['rollback', 'v2'])
	})
	step('mudança que exige o app parado espera a confirmação', () => {
		mongo('db.Smoke.insertOne({ from: "antes" })')
		publish('v8', `USER root\n${BREAKING_MIGRATION}\nUSER node`)
		app(['auto-update', 'run'], { fails: /renomeia Smoke\.from[^]*--confirm-migration/ })
		expect(live(), 'v2', 'sem a confirmação')
		expect(mongo('db.Smoke.findOne().from'), 'antes', 'dado sem a confirmação')
		app(['update', '--confirm-migration'])
		expect(live(), 'v8', 'com a confirmação')
		expect(mongo('db.Smoke.findOne().origin'), 'antes', 'dado com a confirmação')
		app(['rollback', 'v2'], { fails: /anterior à última migração[^]*restore backups\/update-/ })
		expect(live(), 'v8', 'depois do rollback recusado')
	})
	step('restore traz de volta o que o backup guardou', () => {
		app(['backup', 'backups/teste.archive.gz'])
		mongo('db.Smoke.updateOne({}, { $set: { origin: "depois" } })')
		mongo('db.CriadaDepois.insertOne({})')
		app(['restore', 'backups/teste.archive.gz'])
		expect(mongo('db.Smoke.findOne().origin'), 'depois', 'sem --confirm')
		app(['restore', 'backups/teste.archive.gz', '--confirm=smoke-vm'])
		expect(mongo('db.Smoke.findOne().origin'), 'antes', 'com --confirm')
		expect(mongo('db.CriadaDepois.countDocuments()'), '0', 'coleção criada depois do backup')
		app(['compose', 'start', 'app'])
	})
	step('o update guarda só os últimos backups dele', () => {
		app(['rollback', 'v8'])
		publish('v9')
		app(['update'])
		const kept = readdirSync(join(vm, 'backups'))
		expect(kept.filter((name) => name.startsWith('update-')).length, 5, 'backups do update')
		expect(kept.includes('teste.archive.gz'), true, 'backup feito à mão')
		if (!/Slot [ab]: no ar v9/.test(app(['status']))) throw new Error('o status não mostra a versão no ar')
	})
	step('restore funciona numa VM nova, antes do primeiro update', () => {
		docker(['compose', '--profile', '*', 'down', '-v', '--timeout', '1'])
		app(['restore', 'backups/teste.archive.gz', '--confirm=smoke-vm'])
		app(['update'])
		expect(live(), 'v9', 'na VM nova')
		expect(mongo('db.Smoke.findOne().origin'), 'antes', 'dado na VM nova')
	})
	expect(readFileSync(join(vm, '.env'), 'utf8').includes('SPACES_BUCKET=smoke'), true, '.env preservado')
}

const startedAt = Date.now()
function step(name, run) {
	const done = () => console.log(`OK (${Math.round((Date.now() - startedAt) / 1000)} s): ${name}`)
	const result = run()
	return result instanceof Promise ? result.then(done) : done()
}

/** Apaga tudo o que um ensaio põe no Docker, pelo rótulo: o `compose down` precisaria do .env, que pode ter sumido. */
function cleanUp(directory) {
	const options = { stdio: 'ignore' }
	const list = (...args) => docker(args).split('\n').filter(Boolean)
	const remove = (command, names) => names.length > 0 && spawnSync('docker', [...command, ...names], options)
	const project = ['-q', '--filter', 'label=com.docker.compose.project=smoke-vm']
	remove(['rm', '-fv'], [PROXY, ...list('ps', '-a', ...project)])
	remove(['volume', 'rm'], list('volume', 'ls', ...project))
	remove(['network', 'rm'], list('network', 'ls', ...project))
	const tags = [IMAGE, 'smoke-vm-app'].flatMap((name) =>
		list('image', 'ls', name, '--format', '{{.Repository}}:{{.Tag}}')
	)
	remove(['image', 'rm', '-f'], tags)
	// Por último: enquanto o registro existe, outro ensaio não começa.
	remove(['rm', '-fv'], [REGISTRY])
	if (directory) rmSync(directory, { recursive: true, force: true })
}

/** O processo é de um ensaio? O número dele pode ter passado para outro programa, ou para este. */
function isRehearsal(pid) {
	if (Number(pid) === process.pid) return false
	try {
		return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('smoke-vm.mjs')
	} catch {
		return false
	}
}

/** O `app.sh` de um ensaio morto segue sozinho e recriaria containers durante a limpeza. */
function killOrphans(directory) {
	for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
		try {
			if (readlinkSync(`/proc/${pid}/cwd`).startsWith(`${directory}/`)) process.kill(Number(pid), 'SIGKILL')
		} catch {
			// O processo acabou ou é de outro usuário.
		}
	}
}

/** Um ensaio cancelado não chega ao `finally`. O dono está nos rótulos do registro, o primeiro container a subir. */
function removeLeftovers() {
	const [registry] = docker(['ps', '-aq', '--filter', `name=^${REGISTRY}$`]).split('\n')
	let directory
	if (registry) {
		const label = (name) => docker(['inspect', '-f', `{{index .Config.Labels "${name}"}}`, registry])
		const pid = label('smoke.pid')
		if (!pid)
			throw new Error(
				`o ${REGISTRY} é de uma versão anterior do ensaio. Se nenhum estiver rodando: docker rm -fv ${REGISTRY} ${PROXY}`
			)
		if (isRehearsal(pid)) throw new Error(`já há um ensaio nesta máquina (processo ${pid}). Espere ele terminar`)
		directory = label('smoke.dir')
		if (!directory.startsWith(join(tmpdir(), 'smoke-vm-'))) directory = undefined
		if (directory) killOrphans(directory)
	}
	cleanUp(directory)
}

mkdirSync(vm)
try {
	removeLeftovers()
	if (source === '--clean') {
		rmSync(dir, { recursive: true, force: true })
		process.exit()
	}
	docker([
		...['run', '-d', '--name', REGISTRY, '--label', `smoke.pid=${process.pid}`, '--label', `smoke.dir=${dir}`],
		...['-p', `127.0.0.1:${REGISTRY_PORT}:5000`, 'registry:2'],
	])
} catch (error) {
	// Fora do `finally`: a limpeza derrubaria o ensaio que já está rodando.
	console.error(`FALHA: ${error.stderr || error.message}`)
	rmSync(dir, { recursive: true, force: true })
	process.exit(1)
}
try {
	await rehearse()
} catch (error) {
	console.error(`FALHA: ${error.message}`)
	process.exitCode = 1
} finally {
	cleanUp(dir)
}
