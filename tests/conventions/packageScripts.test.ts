import packageJson from '../../package.json'

describe('package.json', () => {
	it('mantém os scripts em ordem alfabética', () => {
		const names = Object.keys(packageJson.scripts)
		expect(names).toEqual([...names].sort())
	})
})
