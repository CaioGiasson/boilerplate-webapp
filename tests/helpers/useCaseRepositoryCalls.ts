import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

const READ_METHOD = /^(find|list|count|sum|exists|recoverFrom)/

function parse(path: string): ts.SourceFile {
	return ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
	visit(node)
	ts.forEachChild(node, (child) => walk(child, visit))
}

/** Nomes dos métodos públicos de todos os repositories. */
export function listRepositoryMethods(): Set<string> {
	const dir = join(process.cwd(), 'src', 'repositories')
	const names = new Set<string>()
	for (const file of readdirSync(dir).filter((name) => name.endsWith('.repository.ts'))) {
		walk(parse(join(dir, file)), (node) => {
			if (ts.isMethodDeclaration(node)) names.add(node.name.getText())
		})
	}
	return names
}

/** Variáveis e parâmetros que guardam um repository no arquivo (`const x = new YRepository(…)`, `x: YRepository`). */
function listRepositoryVariables(source: ts.SourceFile): Set<string> {
	const names = new Set<string>()
	walk(source, (node) => {
		if (!ts.isVariableDeclaration(node) && !ts.isParameter(node)) return
		const origin = [node.type, node.initializer].map((part) => part?.getText(source) ?? '').join(' ')
		if (/^\s*(new )?\w+Repository\b/.test(origin)) names.add(node.name.getText(source))
	})
	return names
}

export type UseCaseCalls = { transactional: boolean; reads: string[]; writes: string[]; usesPhases: boolean }

/**
 * Chamadas a repositories feitas por um use case, inclusive pelas funções de `useCases/shared` que ele importa.
 * Leitura ou escrita é decidida pelo nome do método: serve para convenção, não para provar o acesso ao banco.
 * Não vê escrita dentro de laço, repository guardado em campo da classe, escrita feita por manager nem método de
 * repository que escreve mais de uma vez.
 */
export function readUseCaseCalls(path: string, repositoryMethods: Set<string>): UseCaseCalls {
	const result: UseCaseCalls = { transactional: true, reads: [], writes: [], usesPhases: false }

	const collect = (file: string, only?: Set<string>): void => {
		const source = parse(file)
		const variables = listRepositoryVariables(source)
		const inspect = (root: ts.Node): void =>
			walk(root, (node) => {
				if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
				const method = node.expression.name.text
				const receiver = node.expression.expression.getText(source)
				if (!repositoryMethods.has(method)) return
				if (!variables.has(receiver) && !/^new \w+Repository\(/.test(receiver)) return
				;(READ_METHOD.test(method) ? result.reads : result.writes).push(method)
			})

		if (only) {
			source.statements
				.filter((node) => ts.isFunctionDeclaration(node) && only.has(node.name?.text ?? ''))
				.forEach(inspect)
			return
		}
		inspect(source)
		for (const statement of source.statements) {
			if (!ts.isImportDeclaration(statement)) continue
			const from = (statement.moduleSpecifier as ts.StringLiteral).text
			const bindings = statement.importClause?.namedBindings
			if (from === '@/utils/workUnitPhases')
				result.usesPhases = /\brun[A-Z]\w+/.test(bindings?.getText(source) ?? '')
			if (!from.startsWith('@/useCases/shared/') || !bindings || !ts.isNamedImports(bindings)) continue
			const names = new Set(bindings.elements.map((element) => (element.propertyName ?? element.name).text))
			collect(join(process.cwd(), `${from.replace('@/', 'src/')}.ts`), names)
		}
	}

	collect(path)
	walk(parse(path), (node) => {
		if (!ts.isGetAccessorDeclaration(node) || node.name.getText() !== 'transactional') return
		result.transactional = !/\breturn false\b/.test(node.body?.getText() ?? '')
	})
	return result
}
