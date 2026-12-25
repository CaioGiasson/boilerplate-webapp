import { renderToStaticMarkup } from 'react-dom/server'
import { JsonLd } from '@/components/seo/JsonLd'

describe('JsonLd', () => {
	it('um texto não consegue fechar a tag', () => {
		const html = renderToStaticMarkup(<JsonLd data={{ name: '</script><script>alert(1)</script>' }} />)

		expect(html.match(/<\/script>/g)).toHaveLength(1)
		expect(JSON.parse(html.replace(/^<script[^>]*>|<\/script>$/g, ''))).toEqual({
			name: '</script><script>alert(1)</script>',
		})
	})
})
