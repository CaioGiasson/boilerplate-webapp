import { UploadQueue, type UploadFn } from '@/lib/uploadQueue'

type Call = { name: string; signal: AbortSignal; progress: (n: number) => void; ok: () => void; fail: () => void }

function createQueue() {
	const calls: Call[] = []
	const upload: UploadFn<string> = (file, { onProgress, signal }) =>
		new Promise((resolve, reject) => {
			calls.push({
				name: file.name,
				signal,
				progress: onProgress,
				ok: () => resolve(`id-${file.name}`),
				fail: () => reject(new Error(file.name)),
			})
		})
	const queue = new UploadQueue(upload)
	const add = (...names: string[]) => queue.add(names.map((name) => new File([''], name)))
	const state = () => queue.getItems().map(({ file, status }) => `${file.name}:${status}`)
	const started = () => calls.map((call) => call.name)
	return { queue, calls, add, state, started }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

describe('UploadQueue', () => {
	it('envia dois por vez, e a falha de um não para os outros', async () => {
		const { calls, add, state, started, queue } = createQueue()
		add('a', 'b', 'c')
		expect(state()).toEqual(['a:uploading', 'b:uploading', 'c:waiting'])

		calls[0].fail()
		await settle()
		expect(state()).toEqual(['a:failed', 'b:uploading', 'c:uploading'])

		calls[1].ok()
		calls[2].ok()
		await settle()
		expect(state()).toEqual(['a:failed', 'b:done', 'c:done'])
		expect(queue.getItems()[1]).toMatchObject({ progress: 1, result: 'id-b' })
		expect(started()).toEqual(['a', 'b', 'c'])
	})

	it('tentar de novo espera a vez e zera o progresso; só vale para o que falhou', async () => {
		const { queue, calls, add, state, started } = createQueue()
		add('a', 'b', 'c')
		calls[0].progress(0.4)
		calls[0].fail()
		await settle()

		queue.retry(1)
		queue.retry(2)
		expect(state()).toEqual(['a:waiting', 'b:uploading', 'c:uploading'])
		expect(queue.getItems()[0]).toMatchObject({ progress: 0, error: undefined })

		calls[1].ok()
		await settle()
		expect(started()).toEqual(['a', 'b', 'c', 'a'])
	})

	it('cancelar aborta e tira da lista, mas a vaga só abre quando o envio termina', async () => {
		const { queue, calls, add, state, started } = createQueue()
		add('a', 'b', 'c')
		queue.remove(1)
		expect(calls[0].signal.aborted).toBe(true)
		expect(state()).toEqual(['b:uploading', 'c:waiting'])
		expect(started()).toEqual(['a', 'b'])

		calls[0].fail()
		await settle()
		expect(state()).toEqual(['b:uploading', 'c:uploading'])
	})

	it('limpar cancela tudo e não começa o que esperava', async () => {
		const { queue, calls, add, started } = createQueue()
		add('a', 'b', 'c')
		queue.clear()
		calls.forEach((call) => call.fail())
		await settle()
		expect(calls.every((call) => call.signal.aborted)).toBe(true)
		expect(queue.getItems()).toEqual([])
		expect(started()).toEqual(['a', 'b'])
	})
})
