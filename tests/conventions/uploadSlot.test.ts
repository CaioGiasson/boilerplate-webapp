import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Lê o corpo de um arquivo enviado. */
const READS_UPLOAD = /\breadJsonBodyCapped\(|\.(formData|arrayBuffer|blob)\(|request\.body\b/

it('rota que recebe arquivo passa por withUploadSlot', () => {
	const root = process.cwd()
	const routes = globSync('src/{controllers,app/api}/**/*.ts', { cwd: root })
		.map((file) => ({ file, source: readFileSync(join(root, file), 'utf8') }))
		.filter(({ source }) => READS_UPLOAD.test(source))

	expect(routes.length).toBeGreaterThan(0)
	expect(routes.filter(({ source }) => !source.includes('withUploadSlot(')).map(({ file }) => file)).toEqual([])
})
