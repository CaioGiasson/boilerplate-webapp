import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findSpreadAfterHandler } from '../helpers/findSpreadAfterHandler'

const COMPONENT_DIRS = ['src/design-system', 'src/components/ui']

const files = COMPONENT_DIRS.flatMap((dir) =>
	readdirSync(join(process.cwd(), dir))
		.filter((name) => name.endsWith('.tsx'))
		.map((name) => `${dir}/${name}`)
)

describe('props espalhadas nos componentes compartilhados', () => {
	it('a verificação acusa spread depois do handler e aceita antes', () => {
		expect(findSpreadAfterHandler('const a = <button onClick={run} {...props} />')).toEqual(['1: <button> onClick'])
		expect(findSpreadAfterHandler('const a = <button {...props} onClick={run} />')).toEqual([])
	})

	it.each(files)('%s não deixa o spread sobrescrever um handler', (file) => {
		expect(findSpreadAfterHandler(readFileSync(join(process.cwd(), file), 'utf8'))).toEqual([])
	})
})
