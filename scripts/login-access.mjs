/**
 * Quem pode entrar no app. Tudo vale na hora, sem reiniciar e sem variável de ambiente.
 *
 * Uso:
 *   npm run promote-admin -- <email> [--confirm]      cria a conta ou promove a ADMIN
 *   npm run user-allow -- <email> [--confirm]         libera a pessoa (cria a conta se faltar)
 *   npm run user-revoke -- <email> [--confirm]        tira a liberação e encerra as sessões
 *   npm run restrict-login -- <on|off|status> [--confirm]
 *
 * Em produção exige --confirm. Guia: docs/operators/login-access.md
 */
import { config as loadEnv } from 'dotenv'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PrismaClient } from '@prisma/client'
import { isProductionEnv, maskEmail } from './lib/operator.mjs'
import {
	LoginAccessError,
	allowLogin,
	isLoginRestricted,
	loginAccessStatus,
	promoteAdmin,
	revokeLogin,
	setLoginRestriction,
} from './lib/loginAccess.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
loadEnv({ path: resolve(__dirname, '../.env') })

const confirm = process.argv.includes('--confirm')
const [command, rawValue] = process.argv.slice(2).filter((arg) => arg !== '--confirm')
const value = rawValue?.trim().toLowerCase() ?? ''

const FIRST_ACCESS =
	'A conta não tem senha. A pessoa cria a dela em "Esqueci minha senha", na tela de login, ou entra com o Google.'

async function describeRestriction(prisma) {
	if (!(await isLoginRestricted(prisma))) {
		console.log('O login está aberto a todos: a liberação só passa a valer com npm run restrict-login -- on')
	}
}

const COMMANDS = {
	'promote-admin': async (prisma) => {
		const { nickname, needsPassword, changed } = await promoteAdmin(prisma, value)
		console.log(`${nickname} (${maskEmail(value)}) ${changed ? 'agora é ADMIN.' : 'já era ADMIN.'}`)
		if (needsPassword) console.log(FIRST_ACCESS)
	},
	'user-allow': async (prisma) => {
		const { nickname, needsPassword, changed } = await allowLogin(prisma, value)
		console.log(`${nickname} (${maskEmail(value)}) ${changed ? 'pode entrar.' : 'já podia entrar.'}`)
		if (needsPassword) console.log(FIRST_ACCESS)
		await describeRestriction(prisma)
	},
	'user-revoke': async (prisma) => {
		const { nickname } = await revokeLogin(prisma, value)
		console.log(`${nickname} (${maskEmail(value)}) não está mais na lista. Sessões encerradas.`)
		await describeRestriction(prisma)
	},
	'restrict-login': async (prisma) => {
		if (value === 'status') {
			const { restricted, admins, allowed } = await loginAccessStatus(prisma)
			console.log(`Login ${restricted ? 'restrito' : 'aberto a todos'}. Admins: ${admins}.`)
			console.log(`Pessoas liberadas: ${allowed.length}`)
			for (const user of allowed) console.log(`- ${user.nickname} (${maskEmail(user.email)})`)
			return
		}
		if (value === 'on') console.log('Ligando e encerrando as sessões de quem não está liberado...')
		await setLoginRestriction(prisma, value === 'on')
		console.log(value === 'on' ? 'Login restrito a admins e pessoas liberadas.' : 'Login aberto a todos.')
	},
}

const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const valid = command === 'restrict-login' ? ['on', 'off', 'status'].includes(value) : command in COMMANDS && isEmail

async function main() {
	if (!valid) {
		const usage = command === 'restrict-login' ? '<on|off|status>' : '<email>'
		console.error(`Uso: npm run ${command ?? 'restrict-login'} -- ${usage} [--confirm]`)
		process.exit(1)
	}
	if (isProductionEnv() && !confirm && value !== 'status') {
		console.error('Ambiente de produção: acrescente --confirm para gravar.')
		process.exit(1)
	}

	const prisma = new PrismaClient()
	try {
		await COMMANDS[command](prisma)
	} finally {
		await prisma.$disconnect()
	}
}

main().catch((error) => {
	console.error(error instanceof LoginAccessError ? error.message : error)
	process.exit(1)
})
