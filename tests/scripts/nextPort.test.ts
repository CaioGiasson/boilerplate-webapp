import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Roda o script de verdade ao lado de um `next` falso, que mostra o que recebeu e sai ao receber o sinal. */
const FAKE_NEXT = `
process.on('SIGTERM', () => { console.log('SIGTERM'); process.exit(0) })
console.log(process.argv[2], process.env.PORT, process.env.NEXT_MANUAL_SIG_HANDLE ?? 'sem variável')
setInterval(() => {}, 1000)
`

// No Windows não há SIGTERM para repassar.
const describePosix = process.platform === 'win32' ? describe.skip : describe

describePosix('next-port.mjs', () => {
	let dir: string

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), 'next-port-'))
		mkdirSync(join(dir, 'node_modules/next/dist/bin'), { recursive: true })
		writeFileSync(join(dir, 'node_modules/next/dist/bin/next.js'), FAKE_NEXT)
		writeFileSync(
			join(dir, 'node_modules/next/package.json'),
			JSON.stringify({ exports: { './dist/bin/next': './dist/bin/next.js' } })
		)
		copyFileSync(join(__dirname, '../../scripts/next-port.mjs'), join(dir, 'next-port.mjs'))
	})

	afterAll(() => rmSync(dir, { recursive: true, force: true }))

	function run(mode: string): Promise<{ output: string; code: number | null }> {
		const child = spawn(process.execPath, [join(dir, 'next-port.mjs'), mode], {
			cwd: dir,
			env: { PATH: process.env.PATH, SERVER_PORT: '4321', NODE_ENV: 'test' },
		})
		let output = ''
		return new Promise((resolve) => {
			child.stdout.on('data', (chunk) => {
				if (!output) child.kill('SIGTERM')
				output += String(chunk)
			})
			child.on('close', (code) => resolve({ output, code }))
		})
	}

	it.each([
		['start', 'start 4321 1\nSIGTERM\n'],
		['dev', 'dev 4321 sem variável\nSIGTERM\n'],
	])('%s: repassa o SIGTERM e só o start deixa o sinal com o app', async (mode, output) => {
		await expect(run(mode)).resolves.toEqual({ output, code: 0 })
	})
})
