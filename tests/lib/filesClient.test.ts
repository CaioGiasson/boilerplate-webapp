/**
 * @jest-environment jsdom
 */
import { uploadFile } from '@/lib/files-client'

const upload = {
	fileId: 'f1',
	uploadUrl: 'https://bucket.example.com/pending/x?assinada',
	headers: { 'Content-Type': 'application/pdf' },
}
const answer = (data: object) => ({ ok: true, status: 200, json: async () => ({ success: true, data }) })

class FakeRequest {
	static last: FakeRequest
	/** 0 deixa o envio parado no meio. */
	static answerStatus = 200
	status = 0
	headers: Record<string, string> = {}
	upload: { onprogress?: (event: object) => void } = {}
	onload = () => {}
	onabort = () => {}
	onloadend = () => {}
	open = jest.fn()
	constructor() {
		FakeRequest.last = this
	}
	setRequestHeader(name: string, value: string) {
		this.headers[name] = value
	}
	send = jest.fn(() => {
		if (FakeRequest.answerStatus === 0) return
		this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 })
		this.status = FakeRequest.answerStatus
		this.onload()
		this.onloadend()
	})
	abort() {
		this.onabort()
		this.onloadend()
	}
}

describe('uploadFile', () => {
	const file = new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' })
	const fetchMock = jest.fn()
	/** Os passos pedidos ao servidor, sem o corpo. */
	const steps = () =>
		fetchMock.mock.calls.map(([url, init]) => `${init.method} ${url.replace('/api/v1/files/uploads', '')}`)

	beforeEach(() => {
		FakeRequest.answerStatus = 200
		global.XMLHttpRequest = FakeRequest as never
		global.fetch = fetchMock.mockReset() as never
		fetchMock.mockResolvedValueOnce(answer({ upload })).mockResolvedValueOnce(answer({ file: { id: 'f1' } }))
		fetchMock.mockResolvedValue({ status: 204 })
	})

	it('autoriza, envia com os cabeçalhos assinados, informa o progresso e confirma', async () => {
		const onProgress = jest.fn()
		await expect(uploadFile(file, { onProgress })).resolves.toEqual({ id: 'f1' })

		expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ mimeType: 'application/pdf', sizeBytes: 5 })
		expect(FakeRequest.last.open).toHaveBeenCalledWith('PUT', upload.uploadUrl)
		expect(FakeRequest.last.headers).toEqual(upload.headers)
		expect(FakeRequest.last.send).toHaveBeenCalledWith(file)
		expect(onProgress).toHaveBeenCalledWith(0.25)
		expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/files/uploads/f1/complete')
	})

	it('recusa do armazenamento não chega à confirmação', async () => {
		FakeRequest.answerStatus = 403
		await expect(uploadFile(file)).rejects.toMatchObject({ code: 'STORAGE_REFUSED', status: 403 })
		expect(steps()).toEqual(['POST ', 'DELETE /f1'])
	})

	describe('confirmação que se perde', () => {
		beforeEach(() => jest.useFakeTimers())
		afterEach(() => jest.useRealTimers())

		it('repete só a confirmação, sem reenviar o arquivo', async () => {
			fetchMock.mockReset().mockResolvedValueOnce(answer({ upload }))
			fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
			fetchMock.mockResolvedValueOnce(answer({ file: { id: 'f1' } }))
			const sending = uploadFile(file)
			await jest.advanceTimersByTimeAsync(2_000)
			await expect(sending).resolves.toEqual({ id: 'f1' })
			expect(steps()).toEqual(['POST ', 'POST /f1/complete', 'POST /f1/complete'])
		})

		it('desiste depois de repetir duas vezes, e na hora quando o servidor recusa', async () => {
			fetchMock.mockReset().mockResolvedValueOnce(answer({ upload })).mockRejectedValue(new TypeError('x'))
			const sending = expect(uploadFile(file)).rejects.toMatchObject({ code: 'NETWORK' })
			await jest.advanceTimersByTimeAsync(7_000)
			await sending
			expect(steps().filter((step) => step.endsWith('/complete'))).toHaveLength(3)

			const refused = { status: 400, ok: false, json: async () => ({ success: false, code: 'UPLOAD_REJECTED' }) }
			fetchMock.mockReset().mockResolvedValueOnce(answer({ upload })).mockResolvedValue(refused)
			await expect(uploadFile(file)).rejects.toMatchObject({ code: 'UPLOAD_REJECTED' })
			expect(steps()).toEqual(['POST ', 'POST /f1/complete', 'DELETE /f1'])
		})
	})

	describe('limite do servidor', () => {
		const limited = (seconds: string | null) => ({ status: 429, headers: { get: () => seconds } })
		const denied = { success: false, code: 'RATE_LIMITED', message: 'x' }
		beforeEach(() => jest.useFakeTimers())
		afterEach(() => jest.useRealTimers())

		it('espera o Retry-After e repete só o passo recusado', async () => {
			fetchMock.mockReset().mockResolvedValueOnce(answer({ upload })).mockResolvedValueOnce(limited('5'))
			fetchMock.mockResolvedValueOnce(answer({ file: { id: 'f1' } }))
			const sending = uploadFile(file)

			await jest.advanceTimersByTimeAsync(4_900)
			expect(fetchMock).toHaveBeenCalledTimes(2)
			await jest.advanceTimersByTimeAsync(200)
			await expect(sending).resolves.toEqual({ id: 'f1' })
		})

		it('cancelar interrompe a espera', async () => {
			fetchMock.mockReset().mockResolvedValue(limited('30'))
			const controller = new AbortController()
			const sending = expect(uploadFile(file, { signal: controller.signal })).rejects.toMatchObject({
				code: 'ABORTED',
			})
			await jest.advanceTimersByTimeAsync(1_000)
			controller.abort()
			await sending
			expect(jest.getTimerCount()).toBe(0)
		})

		it('sem prazo, ou depois de três esperas, devolve o erro', async () => {
			const last = { ...limited('5'), ok: false, json: async () => denied }
			fetchMock.mockReset().mockResolvedValue(last)
			const sending = expect(uploadFile(file)).rejects.toMatchObject({ code: 'RATE_LIMITED' })
			await jest.advanceTimersByTimeAsync(15_000)
			await sending
			expect(fetchMock).toHaveBeenCalledTimes(4)

			fetchMock.mockReset().mockResolvedValue({ ...limited(null), ok: false, json: async () => denied })
			await expect(uploadFile(file)).rejects.toMatchObject({ code: 'RATE_LIMITED' })
			expect(fetchMock).toHaveBeenCalledTimes(1)
		})
	})

	it('cancelar interrompe o envio', async () => {
		FakeRequest.answerStatus = 0
		const controller = new AbortController()
		const sending = uploadFile(file, { signal: controller.signal })
		await new Promise((resolve) => setTimeout(resolve))
		controller.abort()

		await expect(sending).rejects.toMatchObject({ code: 'ABORTED' })
		expect(steps()).toEqual(['POST ', 'DELETE /f1'])
	})

	it('cancelar durante a confirmação também vira ABORTED', async () => {
		const controller = new AbortController()
		fetchMock.mockReset().mockResolvedValueOnce(answer({ upload }))
		fetchMock.mockImplementationOnce(async () => {
			controller.abort()
			throw new DOMException('Aborted', 'AbortError')
		})
		fetchMock.mockResolvedValue({ status: 204 })
		await expect(uploadFile(file, { signal: controller.signal })).rejects.toMatchObject({ code: 'ABORTED' })
		expect(steps()).toEqual(['POST ', 'POST /f1/complete', 'DELETE /f1'])
	})
})
