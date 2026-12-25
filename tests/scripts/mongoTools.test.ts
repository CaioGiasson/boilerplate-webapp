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

	it('tira o banco e mantém quem autentica', () => {
		expect(serverUrl('mongodb://ana:s%40@db:27017/app?replicaSet=rs0')).toBe(
			'mongodb://ana:s%40@db:27017/?replicaSet=rs0&authSource=app'
		)
		expect(serverUrl('mongodb://ana:s@db:27017/app?authSource=admin')).toBe(
			'mongodb://ana:s@db:27017/?authSource=admin'
		)
		expect(serverUrl('mongodb+srv://ana:s@x.mongodb.net/app')).toBe('mongodb+srv://ana:s@x.mongodb.net/?')
		expect(serverUrl('mongodb://db:27017/app')).toBe('mongodb://db:27017/?')
	})

	it('no Docker do Windows e do macOS, localhost é a máquina, não o container', () => {
		const url = 'mongodb://ana:s@localhost:27717,127.0.0.1:27718/?authSource=admin'
		expect(forContainer(url, 'linux')).toBe(url)
		expect(forContainer(url, 'win32')).toBe(
			'mongodb://ana:s@host.docker.internal:27717,host.docker.internal:27718/?authSource=admin'
		)
		expect(forContainer('mongodb://localhost.example.com:1/', 'darwin')).toBe('mongodb://localhost.example.com:1/')
	})
})

describe('escolha do programa', () => {
	const only = (available: string) => ({ platform: 'linux', installed: (command: string) => command === available })

	it('prefere o instalado; sem ele, usa o Docker; sem os dois, diz o que instalar', () => {
		expect(resolveTool('mongodump', '/tmp/c.yaml', only('mongodump'))).toEqual({
			command: 'mongodump',
			args: ['--config', '/tmp/c.yaml'],
		})
		expect(resolveTool('mongodump', '/tmp/c.yaml', only('docker')).command).toBe('docker')
		expect(() => resolveTool('mongodump', '/tmp/c.yaml', only('nada'))).toThrow('Instale o mongodump')
	})
})
