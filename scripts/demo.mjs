/**
 * App completo com dados de exemplo, sem `.env`, Docker nem contas externas. Tudo fica em memória e some ao sair.
 *
 * Uso: npm run demo            (porta 3200; os serviços simulados usam a seguinte)
 *      DEMO_PORT=3400 npm run demo
 *
 * Recusa rodar em produção e ignora o `.env`. Guia: docs/operators/demo.md.
 */
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './lib/demoData.mjs'
import { demoPort, startDemo } from './lib/demoServer.mjs'
import { refuseIfProduction } from './lib/operator.mjs'

refuseIfProduction()

try {
	const demo = await startDemo({ port: demoPort() })
	for (const signal of ['SIGINT', 'SIGTERM']) {
		process.once(signal, () => demo.stop().then(() => process.exit(0)))
	}

	console.log(`
App:      ${demo.origin}
E-mails:  ${demo.mailboxUrl}  (confirmação de conta, troca de senha)

Usuário:  ${DEMO_ACCOUNTS.user.email}
Admin:    ${DEMO_ACCOUNTS.admin.email}
Senha:    ${DEMO_PASSWORD}  (as duas contas)

Ctrl+C encerra e apaga tudo.`)

	await demo.exited
	await demo.stop()
} catch (error) {
	console.error(error.message)
	if (error.cause) console.error(String(error.cause))
	process.exit(1)
}
