type JsonLdProps = {
	data: object
}

/** Dados estruturados para os buscadores. O `<` é escapado para um texto não conseguir fechar a tag. */
export function JsonLd({ data }: JsonLdProps) {
	const html = JSON.stringify(data).replace(/</g, '\\u003c')
	return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: html }} />
}
