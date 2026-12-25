import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const lessons = readFileSync(join(process.cwd(), 'tasks', 'lessons.md'), 'utf8')
const entries = lessons
	.split(/^## /m)
	.slice(1)
	.map((entry): [string, string] => [entry.split('\n')[0], entry])

describe('tasks/lessons.md', () => {
	it('tem lições registradas', () => {
		expect(entries.length).toBeGreaterThan(0)
	})

	it.each(entries)('"%s" segue sintoma, causa e prevenção, nessa ordem', (_title, entry) => {
		expect(entry).toMatch(/\*\*Sintoma[^*]*:\*\* \S[\s\S]*\*\*Causa:\*\* \S[\s\S]*\*\*Prevenção:\*\* \S/)
	})
})
