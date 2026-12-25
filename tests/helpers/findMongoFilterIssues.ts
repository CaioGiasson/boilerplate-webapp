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
		if (ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value))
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

/** `null` ou `{ equals: null }`. */
function matchesNull(value: ts.Expression | undefined): boolean {
	return !!value && (value.kind === ts.SyntaxKind.NullKeyword || matchesNull(property(value, 'equals')))
}

/**
 * Filtros `{ campo: null }` sem o par `{ campo: { isSet: false } }` no mesmo `OR`: no MongoDB, o Prisma deixa de fora
 * os documentos que não têm o campo. Olha os `where`, os objetos `Prisma.…WhereInput` e as constantes usadas neles.
 * Devolve `linha: campo`.
 */
export function findNullFilters(file: ts.SourceFile, constants = collectFilterConstants(file)): string[] {
	const found = new Set<string>()
	const seen = new Set<ts.Node>()

	const inspect = (node: ts.Node, covered: ReadonlySet<string>): void => {
		if (ts.isIdentifier(node)) {
			const constant = constants.get(node.text)
			if (constant && !seen.has(constant)) {
				seen.add(constant)
				inspect(constant, new Set())
			}
			return
		}
		if (ts.isShorthandPropertyAssignment(node)) return inspect(node.name, covered)
		if (ts.isPropertyAccessExpression(node)) return
		if (ts.isPropertyAssignment(node)) {
			const key = keyOf(node)
			const value = unwrap(node.initializer)
			// Negado, `null` só deixa passar quem tem valor: o campo ausente fica de fora, como se espera.
			if (key === 'NOT' || key === 'not') return
			if (matchesNull(value)) {
				if (covered.has(key)) return
				const source = node.getSourceFile()
				const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
				found.add(`${source === file ? '' : `${source.fileName}:`}${line}: ${key}`)
				return
			}
			if (key === 'OR' && ts.isArrayLiteralExpression(value)) {
				const absent = value.elements.flatMap((element) =>
					ts.isObjectLiteralExpression(element) && element.properties.length === 1
						? element.properties
								.filter(
									(item) =>
										ts.isPropertyAssignment(item) &&
										property(unwrap(item.initializer), 'isSet')?.kind === ts.SyntaxKind.FalseKeyword
								)
								.map(keyOf)
						: []
				)
				const both = new Set([...covered, ...absent])
				return value.elements.forEach((element) => inspect(element, both))
			}
			return inspect(value, covered)
		}
		ts.forEachChild(node, (child) => inspect(child, covered))
	}

	walk(file, (node) => {
		if (ts.isPropertyAssignment(node) && keyOf(node) === 'where') inspect(node.initializer, new Set())
		if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'where') inspect(node.name, new Set())
		if (ts.isVariableDeclaration(node) && node.initializer && /WhereInput\b/.test(node.type?.getText(file) ?? ''))
			inspect(node.initializer, new Set())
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
