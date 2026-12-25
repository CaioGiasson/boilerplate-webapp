import ts from 'typescript'

/** Filtros guardados em constante (`const NOT_USED = { … }`), por nome. */
export type FilterConstants = Map<string, ts.Expression>
/** Campos opcionais de cada model, com o nome do delegate (`aiLog`). */
export type OptionalFields = Map<string, Set<string>>

export function parseSource(path: string, source: string): ts.SourceFile {
	const kind = path.endsWith('.tsx')
		? ts.ScriptKind.TSX
		: /\.[cm]?js$/.test(path)
			? ts.ScriptKind.JS
			: ts.ScriptKind.TS
	return ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind)
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
	visit(node)
	ts.forEachChild(node, (child) => walk(child, visit))
}

function unwrap(node: ts.Expression): ts.Expression {
	return ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)
		? unwrap(node.expression)
		: node
}

export function collectFilterConstants(file: ts.SourceFile, constants: FilterConstants = new Map()): FilterConstants {
	walk(file, (node) => {
		if (!ts.isVariableDeclaration(node) || !node.initializer || !ts.isIdentifier(node.name)) return
		const value = unwrap(node.initializer)
		if (
			ts.isObjectLiteralExpression(value) ||
			ts.isArrayLiteralExpression(value) ||
			ts.isConditionalExpression(value)
		)
			constants.set(node.name.text, value)
	})
	return constants
}

export function readOptionalFields(schema: string): OptionalFields {
	return new Map(
		[...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map(([, name, body]) => [
			name[0].toLowerCase() + name.slice(1),
			new Set([...body.matchAll(/^\s+(\w+)\s+\w+\?/gm)].map(([, field]) => field)),
		])
	)
}

const keyOf = (node: ts.ObjectLiteralElementLike): string =>
	node.name && (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) ? node.name.text : ''

function property(node: ts.Expression, name: string): ts.Expression | undefined {
	if (!ts.isObjectLiteralExpression(node)) return undefined
	const found = node.properties.find((item) => keyOf(item) === name)
	return found && ts.isPropertyAssignment(found) ? unwrap(found.initializer) : undefined
}

/** `null`, `{ equals: null }` ou `valor ?? null`. */
function matchesNull(value: ts.Expression | undefined): boolean {
	if (!value) return false
	if (value.kind === ts.SyntaxKind.NullKeyword) return true
	if (ts.isBinaryExpression(value) && value.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
		return matchesNull(unwrap(value.right))
	return matchesNull(property(value, 'equals'))
}

/** Campo de `{ campo: { isSet: false } }`. */
function absentField(node: ts.Expression): string[] {
	if (!ts.isObjectLiteralExpression(node) || node.properties.length !== 1) return []
	const [only] = node.properties
	if (!ts.isPropertyAssignment(only)) return []
	return property(unwrap(only.initializer), 'isSet')?.kind === ts.SyntaxKind.FalseKeyword ? [keyOf(only)] : []
}

/**
 * Filtros `{ campo: null }` sem o par `{ campo: { isSet: false } }` no mesmo `OR`: no MongoDB, o Prisma deixa de fora
 * os documentos que não têm o campo. Olha os `where`, o que é tipado como `Prisma.…WhereInput` e as constantes usadas
 * neles. Devolve `linha: campo`.
 */
export function findNullFilters(file: ts.SourceFile, constants = collectFilterConstants(file)): string[] {
	const found = new Set<string>()
	const entered = new Set<ts.Node>()

	const resolve = (node: ts.Expression): ts.Expression => {
		const value = unwrap(node)
		return (ts.isIdentifier(value) && constants.get(value.text)) || value
	}

	const report = (node: ts.Node, field: string): void => {
		const source = node.getSourceFile()
		const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
		found.add(`${source === file ? '' : `${source.fileName}:`}${line}: ${field}`)
	}

	const inspect = (node: ts.Node, covered: ReadonlySet<string>): void => {
		if (ts.isShorthandPropertyAssignment(node)) return inspect(node.name, covered)
		if (ts.isPropertyAccessExpression(node)) return
		if (ts.isIdentifier(node)) {
			const constant = constants.get(node.text)
			if (!constant || entered.has(constant)) return
			// Só evita a recursão: o mesmo filtro pode ter o par num uso e não ter no outro.
			entered.add(constant)
			inspect(constant, covered)
			entered.delete(constant)
			return
		}
		if (ts.isPropertyAssignment(node)) {
			const key = keyOf(node)
			// Negado, `null` só deixa passar quem tem valor: o campo ausente fica de fora, como se espera.
			if (key === 'NOT' || key === 'not') return
			if (matchesNull(unwrap(node.initializer))) {
				if (!covered.has(key)) report(node, key)
				return
			}
			const value = resolve(node.initializer)
			if (key === 'OR' && ts.isArrayLiteralExpression(value)) {
				const both = new Set([
					...covered,
					...value.elements.flatMap((element) => absentField(resolve(element))),
				])
				return value.elements.forEach((element) => inspect(element, both))
			}
			return inspect(node.initializer, covered)
		}
		ts.forEachChild(node, (child) => inspect(child, covered))
	}

	const isFilterType = (type: ts.TypeNode | undefined) => /WhereInput\b/.test(type?.getText(file) ?? '')
	const none = new Set<string>()
	walk(file, (node) => {
		if (ts.isPropertyAssignment(node) && keyOf(node) === 'where') inspect(node.initializer, none)
		if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'where') inspect(node.name, none)
		if (ts.isVariableDeclaration(node) && node.initializer && isFilterType(node.type))
			inspect(node.initializer, none)
		if (ts.isSatisfiesExpression(node) && isFilterType(node.type)) inspect(node.expression, none)
		if (ts.isFunctionLike(node) && 'body' in node && node.body && isFilterType(node.type))
			inspect(node.body as ts.Node, none)
	})
	return [...found]
}

/**
 * `groupBy` por mais de um campo com algum opcional: no MongoDB, um documento sem o campo derruba a consulta com
 * `PrismaClientRustPanicError`. Devolve `linha: model.campo`.
 */
export function findRiskyGroupBy(file: ts.SourceFile, optionalFields: OptionalFields): string[] {
	const found: string[] = []
	walk(file, (node) => {
		if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return
		const { name, expression: delegate } = node.expression
		if (name.text !== 'groupBy' || !ts.isPropertyAccessExpression(delegate)) return
		const by = node.arguments[0] && property(unwrap(node.arguments[0]), 'by')
		if (!by || !ts.isArrayLiteralExpression(by) || by.elements.length < 2) return
		const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
		for (const field of by.elements.filter(ts.isStringLiteral))
			if (optionalFields.get(delegate.name.text)?.has(field.text))
				found.push(`${line}: ${delegate.name.text}.${field.text}`)
	})
	return found
}
