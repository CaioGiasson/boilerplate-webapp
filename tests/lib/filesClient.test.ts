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

	beforeEach(() => {
		FakeRequest.answerStatus = 200
		global.XMLHttpRequest = FakeRequest as never
		global.fetch = fetchMock.mockReset() as never
		fetchMock.mockResolvedValueOnce(answer({ upload })).mockResolvedValueOnce(answer({ file: { id: 'f1' } }))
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
		expect(fetchMock).toHaveBeenCalledTimes(1)
	})

	it('cancelar interrompe o envio', async () => {
		FakeRequest.answerStatus = 0
		const controller = new AbortController()
		const sending = uploadFile(file, { signal: controller.signal })
		await new Promise((resolve) => setTimeout(resolve))
		controller.abort()

		await expect(sending).rejects.toMatchObject({ code: 'ABORTED' })
		expect(fetchMock).toHaveBeenCalledTimes(1)
	})

	it('cancelar durante a confirmação também vira ABORTED', async () => {
		const controller = new AbortController()
		fetchMock.mockReset().mockResolvedValueOnce(answer({ upload }))
		fetchMock.mockImplementationOnce(async () => {
			controller.abort()
			throw new DOMException('Aborted', 'AbortError')
		})
		await expect(uploadFile(file, { signal: controller.signal })).rejects.toMatchObject({ code: 'ABORTED' })
	})
})
