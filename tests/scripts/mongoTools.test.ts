const { describeTarget, forContainer, resolveTool, serverUrl } = require('../../scripts/lib/mongoTools.cjs')

describe('URL do banco para o mongodump e o mongorestore', () => {
	it('mostra o destino sem usuário nem senha', () => {
		expect(describeTarget('mongodb://ana:segredo@db1:27017,db2:27017/app?replicaSet=rs0')).toEqual({
			hosts: 'db1:27017,db2:27017',
			database: 'app',
		})
	})

	it.each(['', 'postgres://localhost/app', 'mongodb://localhost:27017', 'mongodb://localhost:27017/?replicaSet=rs0'])(
		'recusa %p, que não diz qual é o banco',
		(url) => expect(() => describeTarget(url)).toThrow('DATABASE_URL')
	)

	it.each(['mongodb://ana:se@gredo@db:1/app', 'mongodb://ana:se/gredo@db:1/app'])(
		'senha sem codificar (%s) não vaza para o terminal',
		(url) => expect(() => describeTarget(url)).toThrow('codifique')
	)

	it('tira o banco e mantém quem autentica', () => {
		expect(serverUrl('mongodb://ana:s%40@db:27017/app?replicaSet=rs0')).toBe(
			'mongodb://ana:s%40@db:27017/?replicaSet=rs0&authSource=app'
		)
		expect(serverUrl('mongodb://ana:s@db:27017/app?authSource=admin')).toBe(
			'mongodb://ana:s@db:27017/?authSource=admin'
		)
		expect(serverUrl('mongodb://ana:s@db/app?authsource=admin')).toBe('mongodb://ana:s@db/?authsource=admin')
		expect(serverUrl('mongodb://ana:s@db/app?authMechanism=MONGODB-AWS')).not.toContain('authSource')
		expect(serverUrl('mongodb+srv://ana:s@x.mongodb.net/app')).toBe('mongodb+srv://ana:s@x.mongodb.net/?')
		expect(serverUrl('mongodb://db:27017/app')).toBe('mongodb://db:27017/?')
	})

	it('no Docker do Windows e do macOS, localhost é a máquina, não o container', () => {
		const url = 'mongodb://ana:s@localhost:27717,[::1]:27718/?authSource=admin'
		expect(forContainer(url, 'linux')).toBe(url)
		expect(forContainer(url, 'win32')).toBe(
			'mongodb://ana:s@host.docker.internal:27717,host.docker.internal:27718/?authSource=admin'
		)
		// Um servidor só: o replica set mandaria o container procurar `localhost` nele mesmo.
		expect(forContainer('mongodb://127.0.0.1:1/?replicaSet=rs0', 'darwin')).toBe(
			'mongodb://host.docker.internal:1/?replicaSet=rs0&directConnection=true'
		)
		expect(forContainer('mongodb://localhost.example.com:1/', 'darwin')).toBe('mongodb://localhost.example.com:1/?')
	})
})

describe('escolha do programa', () => {
	const only = (available: string) => (command: string) => command === available

	it('prefere o instalado; sem ele, usa o Docker; sem os dois, diz o que instalar', () => {
		expect(resolveTool('mongodump', only('mongodump'))).toBe('local')
		expect(resolveTool('mongodump', only('docker'))).toBe('docker')
		expect(() => resolveTool('mongodump', only('nada'))).toThrow('Instale o mongodump')
	})
})
