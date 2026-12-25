import ts from 'typescript'

/**
 * Elementos JSX em que um `{...props}` vem depois de um handler (`onX`): o spread sobrescreve o handler do componente
 * em silêncio. Devolve `linha: <Tag> onX`.
 */
export function findSpreadAfterHandler(source: string): string[] {
	const file = ts.createSourceFile('component.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
	const found: string[] = []

	const visit = (node: ts.Node): void => {
		if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
			const handlers: string[] = []
			for (const attribute of node.attributes.properties) {
				if (ts.isJsxSpreadAttribute(attribute)) {
					if (handlers.length > 0) {
						const line = file.getLineAndCharacterOfPosition(attribute.getStart(file)).line + 1
						found.push(`${line}: <${node.tagName.getText(file)}> ${handlers.join(', ')}`)
					}
				} else if (/^on[A-Z]/.test(attribute.name.getText(file))) {
					handlers.push(attribute.name.getText(file))
				}
			}
		}
		ts.forEachChild(node, visit)
	}

	visit(file)
	return found
}
