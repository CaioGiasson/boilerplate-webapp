import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

/** Chamadas que saem do banco. Serviço novo com efeito externo: acrescente o método aqui. */
const EXTERNAL_CALLS =
	/(^|\.)(emailService\.send|sendEmailChallenge|sendToUser|createNotification\.run|exchangeCode|fetchUserInfo|fetchImage|storeAvatar)$/
/** Onde a chamada não se repete com a transação. */
const SAFE_PLACES = new Set(['afterCommit', 'externalCall', 'storagePhase', 'storageUpload', 'importAvatarBestEffort'])

function parse(name: string, source: string): ts.SourceFile {
	return ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
}

function nameOf(node: ts.Node): string | undefined {
	if (ts.isCallExpression(node)) {
		return ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : node.expression.getText()
	}
	if (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node)) return node.name.getText()
	return undefined
}

/** `transactional` devolvendo `false`: `execute` roda uma vez só. */
function isNotTransactional(source: ts.SourceFile): boolean {
	return /get transactional\(\): boolean \{\s*return false\s*\}/.test(source.text)
}

function unsafeCalls(source: ts.SourceFile): string[] {
	if (isNotTransactional(source)) return []
	const found: string[] = []
	const visit = (node: ts.Node, safe: boolean): void => {
		if (ts.isCallExpression(node) && !safe && EXTERNAL_CALLS.test(node.expression.getText())) {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart())
			found.push(`${source.fileName}:${line + 1}`)
		}
		const inside = safe || SAFE_PLACES.has(nameOf(node) ?? '')
		ts.forEachChild(node, (child) => visit(child, inside))
	}
	visit(source, false)
	return found
}

describe('efeito externo nos use cases', () => {
	const root = join(process.cwd(), 'src', 'useCases')

	it('fica fora da transação, que pode ser repetida em conflito de escrita', () => {
		const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((name) => name.endsWith('.ts'))
		const calls = files.flatMap((name) => unsafeCalls(parse(name, readFileSync(join(root, name), 'utf8'))))
		expect(calls).toEqual([])
	})

	it('a análise reconhece os dois casos', () => {
		const direct = 'async function execute() { await this.emailService.send(mail) }'
		const scheduled = 'injectables.afterCommit(async () => { await this.emailService.send(mail) })'
		expect(unsafeCalls(parse('a.ts', direct))).toEqual(['a.ts:1'])
		expect(unsafeCalls(parse('b.ts', scheduled))).toEqual([])
		expect(unsafeCalls(parse('c.ts', 'async function f() { await this.webPush.sendToUser(id, x) }'))).toEqual([
			'c.ts:1',
		])
	})
})

describe('repositories', () => {
	it('não ignoram erro de banco: dentro da transação ele a cancela, e o conflito precisa ser visto', () => {
		const root = join(process.cwd(), 'src', 'repositories')
		const silent = readdirSync(root).filter((name) => /catch \{/.test(readFileSync(join(root, name), 'utf8')))
		expect(silent).toEqual([])
	})
})
